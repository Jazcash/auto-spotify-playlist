import nodemailer from "nodemailer";
import { Config } from "./config.js";

export async function sendReauthEmail(
  config: Config,
  reauthUrl: string,
  expiresAt: Date
): Promise<void> {
  const transporter = nodemailer.createTransport({
    service: "gmail",
    auth: {
      user: config.smtpUser,
      pass: config.smtpPass,
    },
  });

  const expiryStr = expiresAt.toLocaleDateString("en-GB", {
    day: "numeric",
    month: "long",
    year: "numeric",
  });

  await transporter.sendMail({
    from: `"Spotify Playlist Bot" <${config.smtpUser}>`,
    to: config.alertEmail,
    subject: "⚠️ Spotify re-authorization required tomorrow",
    html: `
<!DOCTYPE html>
<html>
<body style="font-family: sans-serif; max-width: 560px; margin: 40px auto; color: #222;">
  <div style="background: #1DB954; border-radius: 12px 12px 0 0; padding: 24px 32px;">
    <h1 style="color: #fff; margin: 0; font-size: 22px;">⚠️ Spotify Re-authorization Required</h1>
  </div>
  <div style="border: 1px solid #ddd; border-top: none; border-radius: 0 0 12px 12px; padding: 28px 32px;">
    <p>Your Spotify refresh token expires on <strong>${expiryStr}</strong>.</p>
    <p>
      Spotify now enforces a 6-month expiry on refresh tokens. Once it expires, the
      auto-playlist script will stop working until you re-authorize.
    </p>
    <p>Click the button below to re-authorize now — it only takes a few seconds:</p>
    <div style="text-align: center; margin: 32px 0;">
      <a href="${reauthUrl}"
         style="background: #1DB954; color: #fff; text-decoration: none;
                padding: 14px 32px; border-radius: 50px; font-size: 16px;
                font-weight: bold; display: inline-block;">
        Re-authorize Spotify →
      </a>
    </div>
    <p style="color: #888; font-size: 13px;">
      This link is served by your VPS and will remain active until you complete
      re-authorization. If the link does not work, make sure port 8888 is open on
      your server.
    </p>
  </div>
</body>
</html>`,
  });

  console.log(`Re-authorization email sent to ${config.alertEmail}`);
}
