// Points the bot's webhook at the Worker and registers its commands.
// Usage: npm run telegram:setup  (reads TELEGRAM_BOT_TOKEN, TELEGRAM_WEBHOOK_SECRET, WORKER_URL from .env)

const { TELEGRAM_BOT_TOKEN: token, TELEGRAM_WEBHOOK_SECRET: secret, WORKER_URL: workerUrl } = process.env;
for (const [name, value] of Object.entries({ TELEGRAM_BOT_TOKEN: token, TELEGRAM_WEBHOOK_SECRET: secret, WORKER_URL: workerUrl })) {
  if (!value) {
    console.error(`Missing ${name} in .env`);
    process.exit(1);
  }
}

async function call(method, body) {
  const res = await fetch(`https://api.telegram.org/bot${token}/${method}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  const data = await res.json();
  if (!data.ok) throw new Error(`${method}: ${data.description}`);
  console.log(`${method}: ok`);
}

await call("setWebhook", {
  url: new URL("/telegram/webhook", workerUrl).toString(),
  secret_token: secret,
  allowed_updates: ["message"],
  drop_pending_updates: true,
});
await call("setMyCommands", {
  commands: [
    { command: "necroloto", description: "Ouvrir la partie de l'année" },
    { command: "classement", description: "Afficher le classement" },
    { command: "aide", description: "Aide" },
  ],
});
