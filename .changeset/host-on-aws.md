---
"@invook/web": minor
"@invook/api": minor
"@invook/db-postgres": patch
"@invook/storage-s3": minor
"@invook/ports": minor
"@invook/testing": minor
---

Hosted Invook runs on AWS. The new `infra/` CDK app puts the API on Fargate behind a load balancer, keeps takes in S3, and serves the web app as static files from CloudFront at invook.ai (ADR 0052). The web app builds as a static export with `INVOOK_STATIC_EXPORT=1`, and its page headers live in `page-headers.ts`, which CloudFront also reads. The hosted API reaches S3 with its task role instead of MinIO's keys. Row-level security reads the signed-in person from `invook.user_id()`, because hosted Supabase does not let the API's roles use the `auth` schema, and the unused access token hook is dropped. Dead code is gone: the stub marketing site, the scaffold markers, the multipart and download-link upload methods, the identity directory, and scripts that only printed a message.
