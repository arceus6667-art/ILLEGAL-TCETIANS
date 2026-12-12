import { createClient } from "npm:@supabase/supabase-js@2.120.0";

class Failure extends Error {
  constructor(readonly status: number, message: string) { super(message); }
}

function required(name: string): string {
  const value = Deno.env.get(name);
  if (!value) throw new Failure(503, "Cashfree configuration is pending.");
  return value;
}

const uuid = /^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/i;

function config(mode: "sandbox" | "production") {
  const prefix = mode === "production" ? "CASHFREE_PRODUCTION" : "CASHFREE_SANDBOX";
  return {
    mode,
    base: mode === "production" ? "https://api.cashfree.com/pg" : "https://sandbox.cashfree.com/pg",
    id: required(prefix + "_CLIENT_ID"),
    secret: required(prefix + "_CLIENT_SECRET"),
  };
}

async function cashfree(c: ReturnType<typeof config>, path: string, body?: Record<string, unknown>, idem?: string) {
  const response = await fetch(c.base + path, {
    method: body ? "POST" : "GET",
    headers: {
      "x-api-version": "2025-01-01", "x-client-id": c.id, "x-client-secret": c.secret,
      "content-type": "application/json", ...(idem ? { "x-idempotency-key": idem } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
    signal: AbortSignal.timeout(12000),
  });
  if (!response.ok) throw new Failure(502, "Cashfree could not complete the request. Try checking its status again.");
  return await response.json();
}

async function validSignature(request: Request, raw: Uint8Array, secret: string) {
  const stamp = request.headers.get("x-webhook-timestamp") ?? "";
  const signature = request.headers.get("x-webhook-signature") ?? "";
  if (!/^\d{10,16}$/.test(stamp) || !/^[A-Za-z0-9+/]{43}=$/.test(signature)) return false;
  const encoder = new TextEncoder();
  const prefix = encoder.encode(stamp);
  const payload = new Uint8Array(prefix.length + raw.length);
  payload.set(prefix);
  payload.set(raw, prefix.length);
  const key = await crypto.subtle.importKey("raw", encoder.encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["verify"]);
  return await crypto.subtle.verify("HMAC", key, Uint8Array.from(atob(signature), (x) => x.charCodeAt(0)), payload);
}

Deno.serve(async (req) => {
  const primaryOrigin = Deno.env.get("PORTAL_ORIGIN") || "https://illegal-tcetians.vercel.app";
  const callerOrigin = req.headers.get("origin");
  const secondaryOrigin = Deno.env.get("PORTAL_SECONDARY_ORIGIN");
  const origin = callerOrigin && callerOrigin === secondaryOrigin ? callerOrigin : primaryOrigin;
  const headers = {
    "access-control-allow-origin": origin,
    "access-control-allow-headers": "authorization, apikey, content-type, x-client-info",
    "access-control-allow-methods": "POST, OPTIONS",
    "content-type": "application/json",
  };
  const reply = (value: unknown, status = 200) => new Response(JSON.stringify(value), { status, headers });
  if (req.method === "OPTIONS") return new Response(null, { headers });
  if (req.method !== "POST") return reply({ error: "Method not allowed." }, 405);

  try {
    const project = required("SUPABASE_URL");
    const db = createClient(project, required("SUPABASE_SERVICE_ROLE_KEY"), { auth: { persistSession: false } });
    const route = new URL(req.url);
    const webhook = route.searchParams.get("webhook");
    const findIntent = async (id: string) => {
      const { data, error } = await db.from("tcet_payment_intents").select("id,user_id,amount_inr,environment,status").eq("id", id).maybeSingle();
      if (error) throw error;
      return data;
    };

    async function reconcile(intent: NonNullable<Awaited<ReturnType<typeof findIntent>>>) {
      if (intent.status === "credited") return { status: "credited", mode: intent.environment };
      const c = config(intent.environment);
      const orderId = "tcet_" + intent.id;
      const order = await cashfree(c, "/orders/" + orderId);
      const amountPaise = intent.amount_inr * 100;
      if (order.order_status !== "PAID") return { status: order.order_status === "ACTIVE" ? "pending" : "unpaid", mode: c.mode };
      if (order.order_id !== orderId || order.order_currency !== "INR" || Math.round(Number(order.order_amount) * 100) !== amountPaise) {
        throw new Failure(409, "Payment does not match this top-up.");
      }
      const payments = await cashfree(c, "/orders/" + orderId + "/payments");
      const paid = Array.isArray(payments) && payments.find((p) => p.payment_status === "SUCCESS" && p.order_id === orderId &&
        p.payment_currency === "INR" && Math.round(Number(p.payment_amount) * 100) === amountPaise && /^\d{1,64}$/.test(String(p.cf_payment_id)));
      if (!paid) return { status: "pending", mode: c.mode };
      const { error } = await db.rpc("tcet_settle_cashfree", {
        p_intent: intent.id, p_payment: String(paid.cf_payment_id), p_paise: amountPaise, p_environment: c.mode,
      });
      if (error) throw error;
      return { status: "credited", mode: c.mode };
    }

    if (webhook !== null) {
      if (webhook !== "sandbox" && webhook !== "production") return reply({ error: "Invalid webhook." }, 404);
      const c = config(webhook);
      const raw = new Uint8Array(await req.arrayBuffer());
      if (!(await validSignature(req, raw, c.secret))) return reply({ error: "Invalid signature." }, 401);
      const event = JSON.parse(new TextDecoder().decode(raw));
      if (event.type !== "PAYMENT_SUCCESS_WEBHOOK") return reply({ received: true });
      const orderId = String(event?.data?.order?.order_id ?? "");
      if (!orderId.startsWith("tcet_") || !uuid.test(orderId.slice(5))) return reply({ received: true });
      const intent = await findIntent(orderId.slice(5));
      if (!intent || intent.environment !== c.mode) return reply({ received: true });
      const result = await reconcile(intent);
      return reply({ received: true }, result.status === "credited" ? 200 : 503);
    }

    const token = req.headers.get("authorization")?.match(/^Bearer (\S+)$/i)?.[1];
    if (!token) return reply({ error: "Sign in to continue." }, 401);
    const { data: { user }, error: authError } = await db.auth.getUser(token);
    if (authError || !user) return reply({ error: "Sign in to continue." }, 401);
    const body = await req.json();
    const id = body.intentId;
    if (typeof id !== "string" || !uuid.test(id)) return reply({ error: "Invalid payment reference." }, 400);
    let intent = await findIntent(id);
    if (intent && intent.user_id !== user.id) return reply({ error: "Payment not found." }, 404);
    if (body.action === "status") {
      if (!intent) return reply({ error: "Payment not found." }, 404);
      return reply(await reconcile(intent));
    }
    if (body.action !== "create") return reply({ error: "Invalid payment action." }, 400);

    const client = createClient(project, required("SUPABASE_ANON_KEY"), {
      global: { headers: { Authorization: "Bearer " + token } }, auth: { persistSession: false },
    });
    const permission = await client.rpc("tcet_wallet_checkout_allowed");
    if (permission.error || permission.data !== true) return reply({ error: "An approved TCET student account is required." }, 403);
    const amount = body.amount;
    const phone = String(body.phone ?? "").trim();
    if (!Number.isInteger(amount) || amount < 10 || amount > 5000 || !/^[6-9]\d{9}$/.test(phone)) {
      return reply({ error: "Enter ₹10–₹5,000 in whole rupees and a valid 10-digit mobile number." }, 400);
    }

    const mode = Deno.env.get("CASHFREE_LIVE_ENABLED") === "true" ? "production" : "sandbox";
    const c = config(mode);
    if (!intent) {
      const { error } = await db.from("tcet_payment_intents").insert({ id, user_id: user.id, amount_inr: amount, environment: mode });
      if (error && error.code !== "23505") throw error;
      intent = await findIntent(id);
    }
    if (!intent || intent.user_id !== user.id || intent.amount_inr !== amount || intent.environment !== mode) {
      return reply({ error: "Payment reference has already been used." }, 409);
    }
    if (intent.status === "credited") return reply({ status: "credited", mode });

    const returnUrl = new URL("/wallet", origin);
    returnUrl.searchParams.set("cashfree_intent", id);
    const webhookUrl = new URL(project + "/functions/v1/cashfree-wallet");
    webhookUrl.searchParams.set("webhook", mode);
    const order = await cashfree(c, "/orders", {
      order_id: "tcet_" + id, order_amount: amount, order_currency: "INR",
      customer_details: { customer_id: user.id, customer_phone: phone, customer_email: user.email },
      order_meta: { return_url: returnUrl.href, notify_url: webhookUrl.href },
    }, id);
    if (order.order_id !== "tcet_" + id || typeof order.payment_session_id !== "string") {
      throw new Failure(502, "Cashfree did not open a checkout session.");
    }
    return reply({ paymentSessionId: order.payment_session_id, mode });
  } catch (error) {
    if (error instanceof Failure) return reply({ error: error.message }, error.status);
    return reply({ error: "The payment service could not complete this request." }, 500);
  }
});
