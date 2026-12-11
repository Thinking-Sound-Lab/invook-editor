// SPDX-FileCopyrightText: 2026 Invook contributors
// SPDX-License-Identifier: Apache-2.0

import { fileURLToPath } from "node:url";
import { CfnOutput, Duration, RemovalPolicy, Stack, type StackProps } from "aws-cdk-lib";
import { Certificate, CertificateValidation } from "aws-cdk-lib/aws-certificatemanager";
import { SubnetType, Vpc } from "aws-cdk-lib/aws-ec2";
import { Platform } from "aws-cdk-lib/aws-ecr-assets";
import {
  Cluster,
  ContainerImage,
  CpuArchitecture,
  LogDrivers,
  OperatingSystemFamily,
  Secret as EcsSecret,
} from "aws-cdk-lib/aws-ecs";
import { ApplicationLoadBalancedFargateService } from "aws-cdk-lib/aws-ecs-patterns";
import { ApplicationProtocol, SslPolicy } from "aws-cdk-lib/aws-elasticloadbalancingv2";
import { LogGroup, QueryDefinition, QueryString, RetentionDays } from "aws-cdk-lib/aws-logs";
import {
  BlockPublicAccess,
  Bucket,
  BucketEncryption,
  HttpMethods,
  ObjectOwnership,
} from "aws-cdk-lib/aws-s3";
import { Secret } from "aws-cdk-lib/aws-secretsmanager";
import type { Construct } from "constructs";

const repositoryRoot = fileURLToPath(new URL("../../", import.meta.url));

export interface ApiStackProps extends StackProps {
  readonly apiDomain: string;
  /** The web app's origin, e.g. https://invook.ai. Only it may upload to the bucket from a browser. */
  readonly webOrigin: string;
  readonly supabaseUrl: string;
  readonly secretName: string;
  readonly secretKeys: readonly string[];
  readonly cpu: number;
  readonly memoryMiB: number;
}

/** Queries over the API's log lines; the field names are the ones apps/api/src/log.ts writes. */
const savedQueries: readonly (readonly [string, ConstructorParameters<typeof QueryString>[0]])[] = [
  [
    "Slow requests",
    {
      fields: ["@timestamp", "method", "path", "status", "ms", "bytes", "range"],
      filterStatements: ['event = "request"', "ms >= 1000"],
      sort: "ms desc",
      limit: 100,
    },
  ],
  [
    "Errors",
    {
      fields: [
        "@timestamp",
        "requestId",
        "event",
        "method",
        "path",
        "status",
        "projectId",
        "error",
        "stack",
      ],
      filterStatements: ['level = "error"'],
      sort: "@timestamp desc",
      limit: 100,
    },
  ],
  [
    "Uploads and first passes",
    {
      fields: [
        "@timestamp",
        "event",
        "path",
        "projectId",
        "assetId",
        "bytes",
        "words",
        "ms",
        "error",
      ],
      filterStatements: [
        String.raw`event like /^(take|story|prepare)\./ or path like /\/(uploads|complete|prepare)$/`,
      ],
      sort: "@timestamp desc",
      limit: 200,
    },
  ],
];

/**
 * The API (REST, MCP and the rough cut, with ffmpeg) as one Fargate task behind
 * a load balancer, and the bucket for takes and renders. The default VPC's
 * public subnets keep it free of a NAT gateway (ADR 0005).
 */
export class ApiStack extends Stack {
  /** The bucket's own HTTPS origin, which signed upload URLs point at. */
  readonly uploadOrigin: string;

  constructor(scope: Construct, id: string, props: ApiStackProps) {
    super(scope, id, props);

    // A fixed name, so the web app's editor policy can name the upload origin as text.
    const bucketName = `invook-media-${this.account}-${this.region}`;
    const media = new Bucket(this, "Media", {
      bucketName,
      blockPublicAccess: BlockPublicAccess.BLOCK_ALL,
      encryption: BucketEncryption.S3_MANAGED,
      enforceSSL: true,
      objectOwnership: ObjectOwnership.BUCKET_OWNER_ENFORCED,
      // Browsers PUT takes, pictures and sound to signed URLs, in parts for large files.
      cors: [
        {
          allowedOrigins: [props.webOrigin],
          allowedMethods: [HttpMethods.PUT, HttpMethods.GET, HttpMethods.HEAD],
          allowedHeaders: ["*"],
          exposedHeaders: ["ETag"],
          maxAge: 3600,
        },
      ],
      lifecycleRules: [{ abortIncompleteMultipartUploadAfter: Duration.days(1) }],
      // People's takes outlive a stack update or a mistaken delete.
      removalPolicy: RemovalPolicy.RETAIN,
    });
    this.uploadOrigin = `https://${bucketName}.s3.${this.region}.amazonaws.com`;

    const vpc = Vpc.fromLookup(this, "Vpc", { isDefault: true });
    const cluster = new Cluster(this, "Cluster", { vpc });
    // The API writes one JSON line per request and per step of a first pass (apps/api/src/log.ts).
    const logs = new LogGroup(this, "ApiLogs", { retention: RetentionDays.ONE_MONTH });
    const secret = Secret.fromSecretNameV2(this, "ApiSecret", props.secretName);
    // DNS for the domain is managed outside AWS, so the validation record is added
    // by hand while the deploy waits (docs/deploy.md).
    const certificate = new Certificate(this, "Certificate", {
      domainName: props.apiDomain,
      validation: CertificateValidation.fromDns(),
    });

    const api = new ApplicationLoadBalancedFargateService(this, "Api", {
      cluster,
      cpu: props.cpu,
      memoryLimitMiB: props.memoryMiB,
      desiredCount: 1,
      runtimePlatform: {
        cpuArchitecture: CpuArchitecture.ARM64,
        operatingSystemFamily: OperatingSystemFamily.LINUX,
      },
      // Takes are copied here for ffmpeg, and renders are written here.
      ephemeralStorageGiB: 50,
      assignPublicIp: true,
      taskSubnets: { subnetType: SubnetType.PUBLIC },
      publicLoadBalancer: true,
      certificate,
      protocol: ApplicationProtocol.HTTPS,
      sslPolicy: SslPolicy.RECOMMENDED_TLS,
      redirectHTTP: true,
      idleTimeout: Duration.minutes(5),
      // One task: start the new one before stopping the old, so a deploy does not drop requests.
      minHealthyPercent: 100,
      maxHealthyPercent: 200,
      circuitBreaker: { rollback: true },
      healthCheckGracePeriod: Duration.seconds(60),
      taskImageOptions: {
        image: ContainerImage.fromAsset(repositoryRoot, {
          file: "apps/api/Dockerfile",
          platform: Platform.LINUX_ARM64,
        }),
        containerPort: 3000,
        environment: {
          PORT: "3000",
          AWS_REGION: this.region,
          INVOOK_ORIGIN: `https://${props.apiDomain}`,
          INVOOK_WEB_ORIGIN: props.webOrigin,
          INVOOK_BUCKET: media.bucketName,
          SUPABASE_URL: props.supabaseUrl,
          // Supabase gives signed-in people tokens for the "authenticated" audience.
          INVOOK_JWT_AUDIENCE: "authenticated",
        },
        secrets: Object.fromEntries(
          props.secretKeys.map((key) => [key, EcsSecret.fromSecretsManager(secret, key)]),
        ),
        logDriver: LogDrivers.awsLogs({ streamPrefix: "api", logGroup: logs }),
      },
    });
    api.targetGroup.configureHealthCheck({ path: "/health", healthyHttpCodes: "200" });
    // Requests are short (uploads go straight to S3), so a deploy need not wait the default 5 minutes.
    api.targetGroup.setAttribute("deregistration_delay.timeout_seconds", "30");
    media.grantReadWrite(api.taskDefinition.taskRole);

    // Saved queries in CloudWatch Logs Insights, under Invook/.
    savedQueries.forEach(([name, query], index) => {
      new QueryDefinition(this, `LogQuery${index + 1}`, {
        queryDefinitionName: `Invook/${name}`,
        queryString: new QueryString(query),
        logGroups: [logs],
      });
    });

    new CfnOutput(this, "ApiLogGroup", {
      value: logs.logGroupName,
      description: "The API's logs: aws logs tail <this> --follow",
    });
    new CfnOutput(this, "LoadBalancerDns", {
      value: api.loadBalancer.loadBalancerDnsName,
      description: `Point ${props.apiDomain} here with a CNAME record`,
    });
    new CfnOutput(this, "MediaBucket", { value: media.bucketName });
  }
}
