import type { Env } from "./env";

/** Sends a transactional email through the Cloudflare Email Sending REST API. */
export async function sendEmail(env: Env, to: string, subject: string, text: string, html: string): Promise<boolean> {
  if (!env.CLOUDFLARE_ACCOUNT_ID || !env.EMAIL_API_TOKEN) return false;
  const from = env.EMAIL_FROM || "CampusLoop MCPs <welcome@mail.campusloop.space>";
  const res = await fetch(`https://api.cloudflare.com/client/v4/accounts/${env.CLOUDFLARE_ACCOUNT_ID}/email/sending/send`, {
    method: "POST",
    headers: { Authorization: `Bearer ${env.EMAIL_API_TOKEN}`, "Content-Type": "application/json" },
    body: JSON.stringify({ from, to, subject, text, html }),
  });
  if (!res.ok) {
    console.warn("email send failed", res.status, (await res.text()).slice(0, 300));
    return false;
  }
  return true;
}
