// Prints the GenericCallForwarder input this site builds for a gift: the same giftCalls() the page uses, encoded with
// the AnomaPay SDK's own encoder. Used by scripts/anomapay-fork-test.sh.
// Usage: bun scripts/anomapay-calls.ts <charity> <amount in USDC base units> <receipt bytes32>
import { encodeGenericCalls } from "@anomaorg/anoma-app-sdk";
import { ARB_USDC, giftCalls } from "../src/lib/anomaGift";

const [charity, amount, receipt] = process.argv.slice(2);
if (!/^0x[0-9a-fA-F]{40}$/.test(charity ?? "") || !/^\d+$/.test(amount ?? "") || !/^0x[0-9a-fA-F]{64}$/.test(receipt ?? "")) {
  console.error("usage: bun scripts/anomapay-calls.ts <charity> <amount> <receipt>");
  process.exit(1);
}
// giftCalls only reads the USDC address from AnomaPay's chain config.
const calls = giftCalls({ usdc: { address: ARB_USDC } } as never, charity as `0x${string}`, BigInt(amount), receipt as `0x${string}`);
console.log(encodeGenericCalls(calls));
