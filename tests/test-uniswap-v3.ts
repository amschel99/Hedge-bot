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
    let price: number;
    if (data.price > 1000) {
      price = data.price / Math.pow(10, data.decimals);
    } else {
      price = data.price;
    }
    
    return price;
  } catch (error) {
    console.warn(`Failed to fetch price from Enso for ${tokenAddress}:`, error);
    return null;
  }
}

async function testUniswapV3Pool() {
  // Famous Uniswap V3 WETH/USDC pool on Ethereum mainnet
  // Pool: 0x88e6A0c2dDD26FEEb64F039a2c41296FcB3f5640 (0.05% fee tier)
  // WETH: 0xC02aaA39b223FE8D0A0e5C4F27eAD9083C756Cc2
  // USDC: 0xA0b86991c6218b36c1d19D4a2e9Eb0cE3606eB48
  // Position Manager: 0xC36442b4a4522E871399CD717aBDD847Ab11FE88 (Uniswap V3 NonfungiblePositionManager)
  
  // For V3 pools, you need either:
  // 1. An ERC20 wrapper contract that wraps the position (lpToken = wrapper address)
  // 2. An NFT position (provide positionNFTId and positionManager)
  
  // This test demonstrates with a wrapper contract approach
  // If you have a specific wrapper or NFT, provide it via environment variables
  
  const lpToken = process.env.LP_TOKEN;
  const positionNFTId = process.env.POSITION_NFT_ID ? parseInt(process.env.POSITION_NFT_ID) : undefined;
  const positionManager = process.env.POSITION_MANAGER || '0xC36442b4a4522E871399CD717aBDD847Ab11FE88';
  
  if (!lpToken && !positionNFTId) {
    console.error('❌ Error: LP_TOKEN or POSITION_NFT_ID is required for V3 pools');
    console.error('');
    console.error('For V3 pools, you need to provide either:');
    console.error('  1. An ERC20 wrapper contract: LP_TOKEN=wrapper_address');
    console.error('  2. An NFT position: POSITION_NFT_ID=token_id (position manager will be auto-detected)');
    console.error('');
    console.error('Example with wrapper:');
    console.error('  LP_TOKEN=0x... npm run test:v3');
    console.error('');
    console.error('Example with NFT:');
    console.error('  POSITION_NFT_ID=123 npm run test:v3');
    console.error('  Or specify manager: POSITION_NFT_ID=123 POSITION_MANAGER=0x... npm run test:v3');
    process.exit(1);
  }
  
  const config: Config = {
    chainId: 1, // Ethereum mainnet
    rpcUrl: process.env.RPC_URL || 'https://eth.llamarpc.com',
    tokenA: '0xC02aaA39b223FE8D0A0e5C4F27eAD9083C756Cc2', // WETH
    tokenB: '0xA0b86991c6218b36c1d19D4a2e9Eb0cE3606eB48', // USDC
    lpToken: lpToken || positionManager, // Use wrapper or position manager
    poolAddress: '0x88e6A0c2dDD26FEEb64F039a2c41296FcB3f5640', // WETH/USDC 0.05% pool
    poolType: 'v3',
    positionNFTId: positionNFTId,
    positionManager: positionNFTId ? positionManager : undefined,
    tickLower: process.env.TICK_LOWER ? parseInt(process.env.TICK_LOWER) : undefined,
    tickUpper: process.env.TICK_UPPER ? parseInt(process.env.TICK_UPPER) : undefined,
  };

  console.log('🧪 Testing Uniswap V3 Pool Calculator');
  console.log('==========================================\n');
  console.log('Pool: WETH/USDC (0.05% fee tier) on Ethereum Mainnet');
  console.log('This is one of the most liquid pools on Uniswap V3!');
  console.log('');
  console.log('Configuration:');
  console.log(`  Chain ID: ${config.chainId}`);
  console.log(`  RPC URL: ${config.rpcUrl}`);
  console.log(`  Token A (WETH): ${config.tokenA}`);
  console.log(`  Token B (USDC): ${config.tokenB}`);
  console.log(`  LP Token/Wrapper: ${config.lpToken}`);
  console.log(`  Pool Address: ${config.poolAddress}`);
  console.log(`  Pool Type: ${config.poolType}`);
  if (config.positionNFTId) {
    console.log(`  Position NFT ID: ${config.positionNFTId}`);
    console.log(`  Position Manager: ${config.positionManager}`);
  }
  if (config.tickLower !== undefined && config.tickUpper !== undefined) {
    console.log(`  Tick Range: [${config.tickLower}, ${config.tickUpper}]`);
  }
  console.log('');

  try {
    console.log('⏳ Calculating token amounts...\n');
    const result = await calculateLPTokenAmounts(config);

    console.log('✅ Success! Results (per 1 LP token):');
    console.log('─────────────────────────────────────');
    console.log(`  Token A (WETH): ${result.tokenA.formatted}`);
    console.log(`  Token B (USDC): ${result.tokenB.formatted}`);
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
        console.log(`  WETH: ${formatPrice(prices.tokenA)}`);
        console.log(`  USDC: ${formatPrice(prices.tokenB)}`);
        console.log('');
      } else {
        console.log('⚠️  Could not fetch both prices from Enso API');
        if (priceA !== null) console.log(`  WETH: ${formatPrice(priceA)} (found)`);
        if (priceB !== null) console.log(`  USDC: ${formatPrice(priceB)} (found)`);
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
      console.log(`WETH Contribution:`);
      console.log(`  Amount: ${result.tokenA.formatted} WETH`);
      console.log(`  Price: ${formatPrice(prices.tokenA)}`);
      console.log(`  Value: ${formatPrice(priceResult.breakdown.tokenA.value)}`);
      console.log('');
      console.log(`USDC Contribution:`);
      console.log(`  Amount: ${result.tokenB.formatted} USDC`);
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
      console.log(`  WETH amount per LP: ${result.tokenA.formatted}`);
      console.log(`  USDC amount per LP: ${result.tokenB.formatted}`);
      console.log('');
      
      // Use approximate prices for WETH/USDC
      const examplePrices: TokenPrice = {
        tokenA: 3000.0, // ~$3000 per WETH
        tokenB: 1.0, // $1 per USDC
      };
      
      console.log(`Example prices: WETH = $${examplePrices.tokenA}, USDC = $${examplePrices.tokenB}`);
      const priceResult = calculateLPTokenPrice(
        result.tokenA.formatted,
        result.tokenB.formatted,
        examplePrices
      );
      
      console.log('');
      console.log('Price Breakdown (example):');
      console.log(`  WETH: ${result.tokenA.formatted} × $${examplePrices.tokenA} = ${formatPrice(priceResult.breakdown.tokenA.value)}`);
      console.log(`  USDC: ${result.tokenB.formatted} × $${examplePrices.tokenB} = ${formatPrice(priceResult.breakdown.tokenB.value)}`);
      console.log(`  ─────────────────────────────────────`);
      console.log(`  LP Token Price: ${formatPrice(priceResult.lpPrice)}`);
      console.log('');
      console.log('💡 To get real prices, set ENSO_API_KEY environment variable:');
      console.log('   ENSO_API_KEY=your_key npm run test:v3');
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

testUniswapV3Pool();
