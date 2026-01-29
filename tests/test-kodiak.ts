import { calculateLPTokenAmounts, calculateLPTokenPrice, formatPrice } from '../src/index';
import { Config } from '../src/config';
import type { TokenPrice } from '../src/price';

/**
 * Fetch token price from Enso API
 */
async function fetchPriceFromEnso(
  tokenAddress: string,
  chainId: number,
  apiKey?: string
): Promise<number | null> {
  try {
    const url = `https://api.enso.build/api/v1/prices/${chainId}/${tokenAddress}`;
    const headers: Record<string, string> = {
      'Content-Type': 'application/json',
    };

    if (apiKey) {
      headers['Authorization'] = `Bearer ${apiKey}`;
    }

    const response = await fetch(url, { headers });

    if (!response.ok) {
      if (response.status === 401) {
        console.warn('Enso API: Unauthorized - API key may be invalid or missing');
      } else {
        console.warn(`Enso API error: ${response.status} ${response.statusText}`);
      }
      return null;
    }

    const data = await response.json() as {
      price: number;
      decimals: number;
      symbol?: string;
    };

    // Enso API: price is returned with decimals applied
    // If price is large (> 1000), it likely needs decimals conversion
    // If price is small (< 1), it's likely already in USD format
    let price: number;
    if (data.price > 1000) {
      // Large number, likely needs decimals conversion
      price = data.price / Math.pow(10, data.decimals);
    } else {
      // Small number, likely already in USD
      price = data.price;
    }
    
    return price;
  } catch (error) {
    console.warn(`Failed to fetch price from Enso for ${tokenAddress}:`, error);
    return null;
  }
}

async function testKodiakIsland() {
  // Test configuration for Kodiak Island on Berachain
  const config: Config = {
    chainId: 80094,
    rpcUrl: 'https://rpc.berachain.com',
    tokenA: '0xFCBD14DC51f0A4d49d5E53C2E0950e0bC26d0Dce',
    tokenB: '0x6969696969696969696969696969696969696969',
    lpToken: '0x4a254b11810b8ebb63c5468e438fc561cb1bb1da',
    poolAddress: '0x1127f801cb3ab7bdf8923272949aa7dba94b5805',
    poolType: 'auto', // Will auto-detect Kodiak Island
  };

  console.log('🧪 Testing Kodiak Island LP Token Calculator');
  console.log('==========================================\n');
  console.log('Configuration:');
  console.log(`  Chain ID: ${config.chainId}`);
  console.log(`  RPC URL: ${config.rpcUrl}`);
  console.log(`  Token A: ${config.tokenA}`);
  console.log(`  Token B: ${config.tokenB}`);
  console.log(`  LP Token (Island): ${config.lpToken}`);
  console.log(`  Pool Address: ${config.poolAddress}`);
  console.log(`  Pool Type: ${config.poolType} (auto-detects pool type)`);
  console.log('');

  try {
    console.log('⏳ Calculating token amounts...\n');
    const result = await calculateLPTokenAmounts(config);

    console.log('✅ Success! Results (per 1 LP token):');
    console.log('─────────────────────────────────────');
    console.log(`  Token A: ${result.tokenA.formatted}`);
    console.log(`  Token B: ${result.tokenB.formatted}`);
    console.log('');
    console.log('Raw values (for calculations):');
    console.log(`  Token A: ${result.tokenA.raw.toString()}`);
    console.log(`  Token B: ${result.tokenB.raw.toString()}`);
    console.log('');
    console.log('Token Details:');
    console.log(`  Token A decimals: ${result.tokenA.decimals}`);
    console.log(`  Token B decimals: ${result.tokenB.decimals}`);
    console.log('');

    // LP Price Calculation
    console.log('💰 LP Token Price Calculation:');
    console.log('─────────────────────────────────────');
    
    // Try to fetch prices from Enso API
    const ensoApiKey = process.env.ENSO_API_KEY;
    let prices: TokenPrice | null = null;

    if (ensoApiKey) {
      console.log('Fetching token prices from Enso API...\n');
      const [priceA, priceB] = await Promise.all([
        fetchPriceFromEnso(config.tokenA, config.chainId, ensoApiKey),
        fetchPriceFromEnso(config.tokenB, config.chainId, ensoApiKey),
      ]);

      if (priceA !== null && priceB !== null) {
        prices = {
          tokenA: priceA,
          tokenB: priceB,
        };
        console.log('✅ Fetched prices from Enso API:');
        console.log(`  Token A: ${formatPrice(prices.tokenA)}`);
        console.log(`  Token B: ${formatPrice(prices.tokenB)}`);
        console.log('');
      } else {
        console.log('⚠️  Could not fetch both prices from Enso API');
        if (priceA !== null) console.log(`  Token A: ${formatPrice(priceA)} (found)`);
        if (priceB !== null) console.log(`  Token B: ${formatPrice(priceB)} (found)`);
        console.log('');
      }
    } else {
      console.log('💡 Enso API key not provided. Set ENSO_API_KEY env var to fetch real USD prices.\n');
    }

    if (prices) {
      // Calculate with real prices
      const priceResult = calculateLPTokenPrice(
        result.tokenA.formatted,
        result.tokenB.formatted,
        prices
      );
      
      console.log('📊 LP Token Price Breakdown (USD):');
      console.log('─────────────────────────────────────');
      console.log(`Token A Contribution:`);
      console.log(`  Amount: ${result.tokenA.formatted}`);
      console.log(`  Price: ${formatPrice(prices.tokenA)}`);
      console.log(`  Value: ${formatPrice(priceResult.breakdown.tokenA.value)}`);
      console.log('');
      console.log(`Token B Contribution:`);
      console.log(`  Amount: ${result.tokenB.formatted}`);
      console.log(`  Price: ${formatPrice(prices.tokenB)}`);
      console.log(`  Value: ${formatPrice(priceResult.breakdown.tokenB.value)}`);
      console.log('');
      console.log('─────────────────────────────────────');
      console.log(`💵 LP Token Price: ${formatPrice(priceResult.lpPrice)}`);
      console.log('─────────────────────────────────────');
    } else {
      // Show example calculation
      console.log('Formula: LP Price = (Token A Amount × Token A Price) + (Token B Amount × Token B Price)');
      console.log('');
      console.log('Example calculation:');
      console.log(`  Token A amount per LP: ${result.tokenA.formatted}`);
      console.log(`  Token B amount per LP: ${result.tokenB.formatted}`);
      console.log('');
      
      const examplePrices: TokenPrice = {
        tokenA: 1.00, // $1.00 per token A
        tokenB: 2.00, // $2.00 per token B
      };
      
      console.log(`Example prices: Token A = $${examplePrices.tokenA}, Token B = $${examplePrices.tokenB}`);
      const priceResult = calculateLPTokenPrice(
        result.tokenA.formatted,
        result.tokenB.formatted,
        examplePrices
      );
      
      console.log('');
      console.log('Price Breakdown (example):');
      console.log(`  Token A: ${result.tokenA.formatted} × $${examplePrices.tokenA} = ${formatPrice(priceResult.breakdown.tokenA.value)}`);
      console.log(`  Token B: ${result.tokenB.formatted} × $${examplePrices.tokenB} = ${formatPrice(priceResult.breakdown.tokenB.value)}`);
      console.log(`  ─────────────────────────────────────`);
      console.log(`  LP Token Price: ${formatPrice(priceResult.lpPrice)}`);
      console.log('');
      console.log('💡 To get real prices, set ENSO_API_KEY environment variable:');
      console.log('   ENSO_API_KEY=your_key npm run test');
    }
  } catch (error) {
    console.error('❌ Error:', error);
    if (error instanceof Error) {
      console.error('Error message:', error.message);
      if (error.stack) {
        console.error('\nStack trace:');
        console.error(error.stack);
      }
    }
    process.exit(1);
  }
}

testKodiakIsland();
