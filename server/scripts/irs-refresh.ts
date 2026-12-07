// Downloads IRS Publication 78 (organizations eligible for tax-deductible gifts) and builds its lookup index, if the
// local copy is missing or more than a week old. Run by c4c-api in its own process.
import { refreshPub78 } from "../src/irs";
const n = await refreshPub78();
console.log(`IRS Publication 78: ${n} organizations`);
