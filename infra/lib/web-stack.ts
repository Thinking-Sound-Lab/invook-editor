// SPDX-FileCopyrightText: 2026 Invook contributors
// SPDX-License-Identifier: Apache-2.0

import { existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { CfnOutput, Duration, RemovalPolicy, Stack, type StackProps } from "aws-cdk-lib";
import { Certificate } from "aws-cdk-lib/aws-certificatemanager";
import {
  AllowedMethods,
  CachePolicy,
  Distribution,
  FunctionCode,
  FunctionEventType,
  FunctionRuntime,
  Function as EdgeFunction,
  HeadersFrameOption,
  HeadersReferrerPolicy,
  HttpVersion,
  PriceClass,
  ResponseHeadersPolicy,
  SecurityPolicyProtocol,
  ViewerProtocolPolicy,
  type BehaviorOptions,
  type ResponseSecurityHeadersBehavior,
} from "aws-cdk-lib/aws-cloudfront";
import { S3BucketOrigin } from "aws-cdk-lib/aws-cloudfront-origins";
import { BlockPublicAccess, Bucket, BucketEncryption } from "aws-cdk-lib/aws-s3";
import { BucketDeployment, Source } from "aws-cdk-lib/aws-s3-deployment";
import type { Construct } from "constructs";
import { pageHeaders } from "../../apps/web/page-headers.ts";
import { viewerRequestCode } from "./viewer-request.ts";

/** Where `INVOOK_STATIC_EXPORT=1 next build` writes the web app. */
const webBuild = fileURLToPath(new URL("../../apps/web/out/", import.meta.url));

export interface WebStackProps extends StackProps {
  readonly domain: string;
  /** A certificate in us-east-1 for the domain and its www name. */
  readonly certificateArn: string;
  readonly apiOrigin: string;
  readonly supabaseUrl: string;
  readonly uploadOrigin: string;
}

/** The web app as static files on S3, served by CloudFront with the headers next.config.ts sends locally. */
export class WebStack extends Stack {
  constructor(scope: Construct, id: string, props: WebStackProps) {
    super(scope, id, props);
    if (!existsSync(webBuild)) {
      throw new Error(
        "apps/web/out is missing. Build the web app first: see docs/deploy.md (INVOOK_STATIC_EXPORT=1).",
      );
    }

    const site = new Bucket(this, "Site", {
      blockPublicAccess: BlockPublicAccess.BLOCK_ALL,
      encryption: BucketEncryption.S3_MANAGED,
      enforceSSL: true,
      removalPolicy: RemovalPolicy.DESTROY,
      autoDeleteObjects: true,
    });
    const origin = S3BucketOrigin.withOriginAccessControl(site);
    const routes = new EdgeFunction(this, "Routes", {
      code: FunctionCode.fromInline(viewerRequestCode),
      runtime: FunctionRuntime.JS_2_0,
    });

    const security: ResponseSecurityHeadersBehavior = {
      strictTransportSecurity: {
        accessControlMaxAge: Duration.days(365),
        includeSubdomains: true,
        override: true,
      },
      contentTypeOptions: { override: true },
      referrerPolicy: {
        referrerPolicy: HeadersReferrerPolicy.STRICT_ORIGIN_WHEN_CROSS_ORIGIN,
        override: true,
      },
    };
    const behavior = (id: string, headers: ResponseSecurityHeadersBehavior): BehaviorOptions => ({
      origin,
      viewerProtocolPolicy: ViewerProtocolPolicy.REDIRECT_TO_HTTPS,
      allowedMethods: AllowedMethods.ALLOW_GET_HEAD,
      cachePolicy: CachePolicy.CACHING_OPTIMIZED,
      functionAssociations: [{ function: routes, eventType: FunctionEventType.VIEWER_REQUEST }],
      responseHeadersPolicy: new ResponseHeadersPolicy(this, id, {
        securityHeadersBehavior: headers,
      }),
    });

    // The same pages and values as next.config.ts, for the production build.
    const pages = pageHeaders({
      apiOrigin: props.apiOrigin,
      supabaseUrl: props.supabaseUrl,
      uploadOrigin: props.uploadOrigin,
      production: true,
    });
    const additionalBehaviors: Record<string, BehaviorOptions> = {};
    for (const page of pages) {
      const policy = page.headers.find((header) => header.key === "Content-Security-Policy");
      const frames = page.headers.find((header) => header.key === "X-Frame-Options");
      const unknown = page.headers.filter((header) => header !== policy && header !== frames);
      if (unknown.length > 0) {
        throw new Error(`Map ${unknown.map((header) => header.key).join(", ")} to CloudFront`);
      }
      const headers: ResponseSecurityHeadersBehavior = {
        ...security,
        ...(policy
          ? { contentSecurityPolicy: { contentSecurityPolicy: policy.value, override: true } }
          : {}),
        ...(frames
          ? { frameOptions: { frameOption: HeadersFrameOption.DENY, override: true } }
          : {}),
      };
      const name = page.source.replace(/[^a-z0-9]/gi, "");
      additionalBehaviors[`${page.source}*`] = behavior(`Headers${name}`, headers);
    }

    const distribution = new Distribution(this, "Cdn", {
      domainNames: [props.domain, `www.${props.domain}`],
      certificate: Certificate.fromCertificateArn(this, "Certificate", props.certificateArn),
      minimumProtocolVersion: SecurityPolicyProtocol.TLS_V1_2_2021,
      httpVersion: HttpVersion.HTTP2_AND_3,
      // Includes India and the rest of Asia, where most viewers are.
      priceClass: PriceClass.PRICE_CLASS_200,
      defaultRootObject: "index.html",
      defaultBehavior: behavior("Headers", security),
      additionalBehaviors,
      // The bucket answers 403 for a missing key, because CloudFront cannot list it.
      errorResponses: [403, 404].map((httpStatus) => ({
        httpStatus,
        responseHttpStatus: 404,
        responsePagePath: "/404.html",
        ttl: Duration.minutes(1),
      })),
    });

    new BucketDeployment(this, "Deploy", {
      sources: [Source.asset(webBuild)],
      destinationBucket: site,
      distribution,
      distributionPaths: ["/*"],
      memoryLimit: 512,
    });

    new CfnOutput(this, "DistributionDomain", {
      value: distribution.distributionDomainName,
      description: `Point ${props.domain} (ALIAS) and www.${props.domain} (CNAME) here`,
    });
  }
}
