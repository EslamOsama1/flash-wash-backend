# Flash Wash WhatsApp inbox

## Railway backend

Use a MongoDB replica set (including Atlas) or sharded cluster supporting transactions. Keep DB and JWT_SECRET configured. Enable unique indexes on both WhatsApp collections before accepting traffic. Mongoose creates them by default.

- WHATSAPP_VERIFY_TOKEN — new random secret chosen by the operator. Enter the same value in the Meta callback form.
- WHATSAPP_APP_SECRET — new backend variable containing the app secret from Meta App settings → Basic for the app that signs webhooks.
- WHATSAPP_ACCESS_TOKEN — existing server-side token authorized to send with the selected WhatsApp number.
- WHATSAPP_PHONE_NUMBER_ID — existing Meta phone number ID. Events for other numbers are ignored.
- WHATSAPP_SCHEDULER_ENABLED — set to true on the scheduler instance for automatic notifications.
- FRONTEND_URL — public HTTP(S) origin for rating links, without a path.
- WHATSAPP_DELAY_MINUTES — optional positive integer, default 10.

Never expose secrets through NEXT_PUBLIC variables. Redact query strings (including hub.verify_token), authorization headers and request bodies in proxy and observability logs.

## Connect Meta after deploying

1. Open the correct production app in Meta for Developers. Under WhatsApp → Configuration → Webhooks choose Edit. In the Webhooks product select WhatsApp Business Account if prompted.
2. Set callback URL to https://flash-wash-backend-production.up.railway.app/api/v1/whatsapp/webhook and enter the matching verify token. Select Verify and save.
3. Under Manage webhook fields subscribe to messages. This field carries inbound messages and outgoing status changes.
4. Confirm the app is subscribed to the new WhatsApp Business Account using GET /v23.0/{WABA-ID}/subscribed_apps on graph.facebook.com. If absent, POST to that same path using a bearer token with whatsapp_business_management access to that WABA. Confirm with GET. The server does not read WHATSAPP_BUSINESS_ACCOUNT_ID.
5. Confirm live mode, the registered production number and the approved Arabic template flash_wash_completed_detailsflash_wash_completed_details with three body parameters. The configured callback assumes the Railway origin currently used by the frontend.
6. On rollout, check with an authorized customer-initiated test conversation. Only new events are captured. No historical import or notification replay is performed.

See [Meta callback configuration](https://developers.facebook.com/docs/graph-api/reference/v12.0/app/subscriptions) and [Meta WABA subscription](https://www.postman.com/meta/whatsapp-business-platform/request/c1ai24q/subscribe-to-your-waba).

## Operations

Both dashboards use /whatsapp/conversations under the API base. Read state is shared by staff. Reply requests include a unique clientId. A duplicate returns 422. On an uncertain network result, inspect the conversation before composing another reply. Acceptance is distinct from delivery. Unmatched status records expire after seven days. Template history displays the three dynamic values. Failure to save history after a successful order update does not trigger a resend.

Run node --test whatsapp.test.js with MONGOD_BINARY pointing to a local mongod executable if outside the default Windows MongoDB 9.0 installation. Tests create a temporary loopback replica set and mock Meta. Do not run testWhatsApp.js for automated testing, as it sends a live request.
