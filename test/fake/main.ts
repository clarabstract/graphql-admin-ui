/**
 * Both fakes on fixed ports, to look at the built page by hand:
 * `node test/fake/main.ts [--token-by-hand] [--no-app]
 * [--page-at=<origin> --issuer-at=<origin>]`. The last two are for when
 * something forwards those origins to the ports, such as to try it on a phone.
 */
import { startFakeIssuer } from './issuer.ts';
import { startFakeService } from './service.ts';
import { USERS, type UserName } from './users.ts';

const at = (name: string) => {
  const given = process.argv.find((f) => f.startsWith(`--${name}=`));
  return given ? { reachedAt: new URL(given.slice(name.length + 3)).origin } : {};
};
const flags = process.argv.slice(2).filter((f) => !/^--(page|issuer)-at=/.test(f));
const unknown = flags.filter((f) => f !== '--token-by-hand' && f !== '--no-app');
if (unknown.length) {
  console.error(`Unknown: ${unknown.join(' ')}. Flags: --token-by-hand, --no-app (which implies the first), --page-at=<origin>, --issuer-at=<origin>.`);
  process.exit(1);
}
const app = !flags.includes('--no-app');
const tokenByHand = !app || flags.includes('--token-by-hand');

const issuer = await startFakeIssuer({ port: 9411, ...at('issuer-at') });
const service = await startFakeService({ port: 9410, ...at('page-at'), issuer, app, tokenByHand });
// Long enough to be cut in a table.
const paragraph = 'A girl who was told never to open the green door opens it, and finds a library that lends out years instead of books. ';
service.data().books[2]!.blurb = Array.from({ length: 5 }, (_, n) => `${n + 1}. ${paragraph.repeat(3)}`).join('\n\n');
console.log(`Admin page: ${service.origin}/admin/`);
console.log(app ? `Issuer:     ${issuer.issuer}` : 'No sign-in app.');
if (tokenByHand) {
  for (const user of Object.keys(USERS) as UserName[]) {
    console.log(`\n${user}:\n${await service.tokenFor(user)}`);
  }
}
