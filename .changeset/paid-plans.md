---
"@invook/api": minor
"@invook/billing-dodo": minor
"@invook/core": minor
"@invook/db-postgres": minor
"@invook/ports": minor
"@invook/schema": minor
"@invook/testing": minor
"@invook/web": minor
---

Hosted Invook sells three plans through Dodo Payments: Creator ($29 a month, 10 hours of footage), Pro ($49, 30 hours, 4K exports and AI agents) and Studio ($99, 100 hours). Every plan starts with a 3-day trial. A footage hour is an hour of uploaded takes, counted once when the upload completes; edits and exports never count. The server checks every limit, and a refused request returns `E_PAYMENT_REQUIRED` (HTTP 402) with the plans page's address. The web app has a Plans page, the current plan and usage in Settings and on the upload page, and pricing on the landing page. A server without Dodo keys sells nothing and limits nothing.
