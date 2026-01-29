# LP Token Calculator

Calculate how much of token A and token B is in 1 LP token for both Uniswap V3 pools and Kodiak Island pools.

## Features

- ✅ Supports Kodiak Island pools
- ✅ Supports Uniswap V3 pools
- ✅ Auto-detection of pool type
- ✅ Fully configurable (chain, RPC, tokens, pools)
- ✅ TypeScript with type safety

## Installation

```bash
npm install
```

## Configuration

You can configure the script in two ways:

### 1. Environment Variables

Create a `.env` file (see `.env.example`):

```env
CHAIN_ID=80094
RPC_URL=https://rpc.berachain.com
TOKEN_A=0x...
TOKEN_B=0x...
LP_TOKEN=0x...
POOL_ADDRESS=0x...
POOL_TYPE=auto

# V3 Pool specific (for accurate calculations)
TICK_LOWER=-276324  # Optional: Lower tick of the position
TICK_UPPER=-276300  # Optional: Upper tick of the position
POSITION_NFT_ID=123  # Optional: NFT token ID if LP token is an NFT position
POSITION_MANAGER=0x...  # Optional: Position manager contract address
```

### 2. Command Line Arguments

```bash
npm run dev <tokenA> <tokenB> <lpToken> <poolAddress>
```

## Usage

### Build and Run

```bash
# Build TypeScript
npm run build

# Run
npm start
```

### Development Mode

```bash
npm run dev <tokenA> <tokenB> <lpToken> <poolAddress>
```

### Example

```bash
npm run dev \
  0x1234567890123456789012345678901234567890 \
  0x0987654321098765432109876543210987654321 \
  0xabcdefabcdefabcdefabcdefabcdefabcdefabcd \
  0xfedcbafedcbafedcbafedcbafedcbafedcbafedc
```

## How It Works

### Kodiak Island Pools

For Kodiak Islands, the script:
1. Calls `getUnderlyingBalances()` to get total token0 and token1 amounts (no tick range needed!)
2. Calls `totalSupply()` to get total LP token supply
3. Calculates: `amountPerLP = totalAmount / totalSupply`

**✅ Kodiak Islands work perfectly** - They expose `getUnderlyingBalances()` which directly returns the token amounts, so no tick ranges or complex calculations needed!

### V3 Pools

For V3 pools, **accurate calculations require the position's tick range** (tickLower and tickUpper). The script tries multiple methods to get this information:

1. **Provided tick range** (most accurate): Set `TICK_LOWER` and `TICK_UPPER` environment variables
2. **NFT Position Manager**: If LP token is an NFT, provide `POSITION_NFT_ID` and `POSITION_MANAGER`
3. **Wrapper contract**: Automatically queries `lowerTick()`/`upperTick()` or `tickLower()`/`tickUpper()` from LP token wrapper
4. **Wrapper reserves**: Falls back to `getReserves()`, `totalAssets()`, or `getTotalAmounts()` if tick range unavailable

The script calculates token amounts using Uniswap V3 liquidity math with the exact tick range.

## Pool Type Detection

The script can auto-detect pool type by checking if the LP token contract has the `getUnderlyingBalances()` function (Kodiak Island signature).

**What is "auto"?**
- `POOL_TYPE=auto` (default) - The script automatically detects whether your LP token is:
  - A **Kodiak Island** (if it has `getUnderlyingBalances()` function)
  - A **V3 Pool wrapper** (if it doesn't have Kodiak Island functions)
- `POOL_TYPE=kodiak-island` - Force treat as Kodiak Island
- `POOL_TYPE=v3` - Force treat as V3 pool

**Recommendation:** Use `auto` - it works for 99% of cases and you don't need to know the pool type in advance.

## Output

The script outputs:
- Token A amount per 1 LP token (formatted and raw)
- Token B amount per 1 LP token (formatted and raw)

Example output:
```
Results (per 1 LP token):
  Token A: 0.5 (raw: 500000000000000000)
  Token B: 1.2 (raw: 1200000000000000000)
```

## V3 Pool Accuracy

**For accurate V3 pool calculations, you need the position's tick range.** The script automatically tries to read this from the LP token wrapper contract:

1. ✅ **Auto-read from wrapper** - Most V3 LP wrappers expose `lowerTick()`/`upperTick()` functions, and the script reads these automatically
2. ✅ **Use provided ticks** - If auto-read fails, you can manually set `TICK_LOWER` and `TICK_UPPER` in config
3. ✅ **Query NFT position** - If LP token is an NFT, provide `POSITION_NFT_ID` and `POSITION_MANAGER`
4. ⚠️ **Fall back to wrapper reserves** - If tick range unavailable, tries `getReserves()`/`totalAssets()` (less accurate)
5. ❌ **Error** if none of the above work (prevents inaccurate results)

**Note:** The V3 pool contract itself doesn't store individual position tick ranges - you need to read from the LP token wrapper contract or provide them manually.

### How to Find Tick Range

- **From wrapper contract**: Many V3 LP wrappers expose `lowerTick()` and `upperTick()` functions
- **From NFT position**: Query the position manager with your NFT token ID
- **From pool explorer**: Check the position details on Uniswap/Kodiak frontend
- **Calculate from price range**: Use a tick calculator to convert your price range to ticks

## LP Token Price Calculation

The script can calculate the LP token price if you provide the underlying token prices:

```typescript
import { calculateLPTokenAmounts, calculateLPTokenPrice, formatPrice } from './src/index';

// Get token amounts per LP token
const result = await calculateLPTokenAmounts(config);

// Provide token prices (e.g., from Enso API, DEX, or oracle)
const prices = {
  tokenA: 1.50, // $1.50 per token A
  tokenB: 2.50, // $2.50 per token B
};

// Calculate LP token price
const lpPrice = calculateLPTokenPrice(
  result.tokenA.formatted,
  result.tokenB.formatted,
  prices
);

console.log(`LP Token Price: ${formatPrice(lpPrice.lpPrice)}`);
console.log(`Token A value: ${formatPrice(lpPrice.breakdown.tokenA.value)}`);
console.log(`Token B value: ${formatPrice(lpPrice.breakdown.tokenB.value)}`);
```

**Formula:** `LP Price = (Token A Amount × Token A Price) + (Token B Amount × Token B Price)`

## Testing

A test script is included in the `tests/` folder to test with a real Kodiak Island on Berachain:

```bash
npm run test
```

This will test the calculation with:
- LP Token: `0x4a254b11810b8ebb63c5468e438fc561cb1bb1da` (Kodiak Island)
- Pool: `0x1127f801cb3ab7bdf8923272949aa7dba94b5805`
- Chain: Berachain (80094)

The test includes an example LP price calculation. You can modify `tests/test-kodiak.ts` to test with your own addresses.

## Notes

- The script uses 1e18 as the base unit for "1 LP token" to maintain precision.
- All amounts are returned in the token's native decimals.
- For Kodiak Islands, calculations are always accurate (no tick range needed).

## License

MIT
