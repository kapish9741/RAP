// Prints a new VAPID key pair for Web Push. Put them in .env (locally) or Secret Manager.
// Rotating the pair invalidates every existing push subscription.
import { generateVapidKeys } from '@roadside/notifications';

const keys = generateVapidKeys();
process.stdout.write(`VAPID_PUBLIC_KEY=${keys.publicKey}\nVAPID_PRIVATE_KEY=${keys.privateKey}\n`);
