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


/**
 * Calculate LP price using pool's current price ratio
 * This calculates the LP value in terms of Token A (no external API needed!)
 */
async function calculateLPPriceFromPool(
  poolAddress: string,
  tokenAAddress: string,
  tokenBAddress: string,
  tokenAAmount: string,
  tokenBAmount: string,
  rpcUrl: string
): Promise<{ lpPriceInTokenA: number; priceRatio: number; tokenBPriceInTokenA: number } | null> {
  try {
    const { ethers } = await import('ethers');
    const provider = new ethers.JsonRpcProvider(rpcUrl);
    
    // Get pool contract
    const poolABI = [
      'function token0() view returns (address)',
      'function token1() view returns (address)',
      'function slot0() view returns (uint160 sqrtPriceX96, int24 tick, uint16 observationIndex, uint16 observationCardinality, uint16 observationCardinalityNext, uint8 feeProtocol, bool unlocked)',
    ];
    
    const poolContract = new ethers.Contract(poolAddress, poolABI, provider);
    const [token0, slot0] = await Promise.all([
      poolContract.token0(),
      poolContract.slot0(),
    ]);

    const sqrtPriceX96 = slot0.sqrtPriceX96;
    const Q96 = BigInt(2 ** 96);
    
    // Calculate price: (sqrtPriceX96 / Q96)^2
    // This gives us the price of token1 in terms of token0
    const sqrtPrice = Number(sqrtPriceX96) / Number(Q96);
    const priceRatio = sqrtPrice * sqrtPrice;
    
    const isToken0TokenA = token0.toLowerCase() === tokenAAddress.toLowerCase();
    
    // If token0 is tokenA, then priceRatio = tokenB/tokenA
    // If token0 is tokenB, then priceRatio = tokenA/tokenB, so we need to invert
    const tokenBPriceInTokenA = isToken0TokenA ? priceRatio : 1 / priceRatio;
    
    // Calculate LP price in terms of Token A
    const amountA = parseFloat(tokenAAmount);
    const amountB = parseFloat(tokenBAmount);
    const lpPriceInTokenA = amountA + (amountB * tokenBPriceInTokenA);
    
    return {
      lpPriceInTokenA,
      priceRatio: tokenBPriceInTokenA,
      tokenBPriceInTokenA,
    };
  } catch (error) {
    console.warn('Failed to get price from pool:', error);
    return null;
  }
}

async function calculateLPPrice() {
  // Your configuration
  const config: Config = {
    chainId: 80094,
    rpcUrl: 'https://rpc.berachain.com',
    tokenA: '0xFCBD14DC51f0A4d49d5E53C2E0950e0bC26d0Dce',
    tokenB: '0x6969696969696969696969696969696969696969',
    lpToken: '0x4a254b11810b8ebb63c5468e438fc561cb1bb1da',
    poolAddress: '0x1127f801cb3ab7bdf8923272949aa7dba94b5805',
    poolType: 'auto',
  };

  // Get Enso API key from environment variable or command line
  const ensoApiKey = process.env.ENSO_API_KEY || process.argv[2] || undefined;

  // Get prices from command line args or environment variables (manual override)
  const tokenAPrice = process.env.TOKEN_A_PRICE 
    ? parseFloat(process.env.TOKEN_A_PRICE)
    : process.argv[3] 
    ? parseFloat(process.argv[3])
    : null;
  
  const tokenBPrice = process.env.TOKEN_B_PRICE
    ? parseFloat(process.env.TOKEN_B_PRICE)
    : process.argv[4]
    ? parseFloat(process.argv[4])
    : null;

  console.log('💰 LP Token Price Calculator');
  console.log('==========================================\n');
  console.log('Fetching token amounts...\n');

  try {
    // Get token amounts per LP token
    const result = await calculateLPTokenAmounts(config);

    console.log('Token amounts per 1 LP token:');
    console.log(`  Token A: ${result.tokenA.formatted}`);
    console.log(`  Token B: ${result.tokenB.formatted}`);
    console.log('');

    // Get prices from args, env vars, Enso API, or use pool ratio
    let prices: TokenPrice | null = null;
    
    if (tokenAPrice !== null && tokenBPrice !== null) {
      prices = {
        tokenA: tokenAPrice,
        tokenB: tokenBPrice,
      };
      console.log('Using provided prices:');
      console.log(`  Token A: ${formatPrice(prices.tokenA)}`);
      console.log(`  Token B: ${formatPrice(prices.tokenB)}`);
      console.log('');
    } else {
      // Try to fetch from Enso API first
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
        console.log('💡 Enso API key not provided. Set ENSO_API_KEY env var or pass as first argument to fetch USD prices.\n');
      }

      // If we have USD prices, use them
      if (prices) {
        // Calculate LP price in USD
        const lpPriceResult = calculateLPTokenPrice(
          result.tokenA.formatted,
          result.tokenB.formatted,
          prices
        );

        console.log('📊 LP Token Price Breakdown (USD):');
        console.log('─────────────────────────────────────');
        console.log(`Token A Contribution:`);
        console.log(`  Amount: ${result.tokenA.formatted}`);
        console.log(`  Price: ${formatPrice(prices.tokenA)}`);
        console.log(`  Value: ${formatPrice(lpPriceResult.breakdown.tokenA.value)}`);
        console.log('');
        console.log(`Token B Contribution:`);
        console.log(`  Amount: ${result.tokenB.formatted}`);
        console.log(`  Price: ${formatPrice(prices.tokenB)}`);
        console.log(`  Value: ${formatPrice(lpPriceResult.breakdown.tokenB.value)}`);
        console.log('');
        console.log('─────────────────────────────────────');
        console.log(`💵 LP Token Price: ${formatPrice(lpPriceResult.lpPrice)}`);
        console.log('─────────────────────────────────────');
        console.log('');
        return; // Exit early since we calculated USD price
      } else {
        // Calculate LP price using pool's price ratio (NO EXTERNAL API NEEDED!)
        console.log('📊 Calculating LP price from pool price ratio (no external API needed)...\n');
        const poolPriceData = await calculateLPPriceFromPool(
          config.poolAddress,
          config.tokenA,
          config.tokenB,
          result.tokenA.formatted,
          result.tokenB.formatted,
          config.rpcUrl
        );
        
        if (poolPriceData) {
          console.log('✅ Calculated from pool price ratio:');
          console.log(`  Price ratio: 1 Token B = ${poolPriceData.tokenBPriceInTokenA.toFixed(18)} Token A`);
          console.log(`  LP Token Price: ${poolPriceData.lpPriceInTokenA.toFixed(18)} Token A`);
          console.log('');
          console.log('📊 LP Token Price Breakdown (in Token A terms):');
          console.log('─────────────────────────────────────');
          console.log(`Token A Contribution:`);
          console.log(`  Amount: ${result.tokenA.formatted} Token A`);
          console.log(`  Value: ${result.tokenA.formatted} Token A`);
          console.log('');
          console.log(`Token B Contribution:`);
          console.log(`  Amount: ${result.tokenB.formatted} Token B`);
          console.log(`  Price: ${poolPriceData.tokenBPriceInTokenA.toFixed(18)} Token A per Token B`);
          const tokenBValueInA = parseFloat(result.tokenB.formatted) * poolPriceData.tokenBPriceInTokenA;
          console.log(`  Value: ${tokenBValueInA.toFixed(18)} Token A`);
          console.log('');
          console.log('─────────────────────────────────────');
          console.log(`💵 LP Token Price: ${poolPriceData.lpPriceInTokenA.toFixed(18)} Token A`);
          console.log('─────────────────────────────────────');
          console.log('');
          console.log('💡 To get USD price, multiply by Token A USD price:');
          console.log('   LP Price (USD) = LP Price (Token A) × Token A Price (USD)');
          console.log('');
          return; // Exit early since we calculated it
        }
        
        // Fallback to example prices
        console.log('⚠️  Could not fetch prices automatically.');
        console.log('Using example prices for demonstration.\n');
        console.log('💡 To provide real prices, use:');
        console.log('   npm run price <tokenA_price> <tokenB_price>');
        console.log('   Example: npm run price 1.50 2.50');
        console.log('');
        console.log('Or set environment variables:');
        console.log('   TOKEN_A_PRICE=1.50 TOKEN_B_PRICE=2.50 npm run price');
        console.log('');

        // Use example prices for demonstration
        prices = {
          tokenA: 1.0, // $1.00 per Token A
          tokenB: 2.0, // $2.00 per Token B
        };
        console.log('Using example prices:');
        console.log(`  Token A: ${formatPrice(prices.tokenA)}`);
        console.log(`  Token B: ${formatPrice(prices.tokenB)}`);
        console.log('');
      }
    }

    // Calculate LP price
    const lpPriceResult = calculateLPTokenPrice(
      result.tokenA.formatted,
      result.tokenB.formatted,
      prices
    );

    console.log('📊 LP Token Price Breakdown:');
    console.log('─────────────────────────────────────');
    console.log(`Token A Contribution:`);
    console.log(`  Amount: ${result.tokenA.formatted}`);
    console.log(`  Price: ${formatPrice(prices.tokenA)}`);
    console.log(`  Value: ${formatPrice(lpPriceResult.breakdown.tokenA.value)}`);
    console.log('');
    console.log(`Token B Contribution:`);
    console.log(`  Amount: ${result.tokenB.formatted}`);
    console.log(`  Price: ${formatPrice(prices.tokenB)}`);
    console.log(`  Value: ${formatPrice(lpPriceResult.breakdown.tokenB.value)}`);
    console.log('');
    console.log('─────────────────────────────────────');
    console.log(`💵 LP Token Price: ${formatPrice(lpPriceResult.lpPrice)}`);
    console.log('─────────────────────────────────────');
    console.log('');
    console.log('💡 To use real prices, provide them like this:');
    console.log('   const prices = { tokenA: 1.50, tokenB: 2.50 };');
    console.log('   const lpPrice = calculateLPTokenPrice(');
    console.log('     result.tokenA.formatted,');
    console.log('     result.tokenB.formatted,');
    console.log('     prices');
    console.log('   );');
  } catch (error) {
    console.error('❌ Error:', error);
    if (error instanceof Error) {
      console.error('Error message:', error.message);
    }
    process.exit(1);
  }
}

calculateLPPrice();
