/**
 * Both fakes on fixed ports, to look at the built page by hand:
 * `node test/fake/main.ts [--token-by-hand] [--no-app]`.
 */
import { startFakeIssuer } from './issuer.ts';
import { startFakeService } from './service.ts';
import { USERS, type UserName } from './users.ts';

const flags = process.argv.slice(2);
const unknown = flags.filter((f) => f !== '--token-by-hand' && f !== '--no-app');
if (unknown.length) {
  console.error(`Unknown: ${unknown.join(' ')}. Flags: --token-by-hand, --no-app (which implies the first).`);
  process.exit(1);
}
const app = !flags.includes('--no-app');
const tokenByHand = !app || flags.includes('--token-by-hand');

const issuer = await startFakeIssuer({ port: 9411 });
const service = await startFakeService({ port: 9410, issuer, app, tokenByHand });
console.log(`Admin page: ${service.origin}/admin/`);
console.log(app ? `Issuer:     ${issuer.issuer}` : 'No sign-in app.');
if (tokenByHand) {
  for (const user of Object.keys(USERS) as UserName[]) {
    console.log(`\n${user}:\n${await service.tokenFor(user)}`);
  }
}
