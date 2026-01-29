import 'dotenv/config';
import { ethers } from 'ethers';
import { Config, defaultConfig } from './src/config';
import { calculateExposure } from './src/exposure';
import { calculateLPTokenPrice, formatPrice } from './src/index';
import type { TokenPrice } from './src/price';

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
      return null;
    }

    const data = await response.json() as {
      price: number;
      decimals: number;
    };

    let price: number;
    if (data.price > 1000) {
      price = data.price / Math.pow(10, data.decimals);
    } else {
      price = data.price;
    }
    
    return price;
  } catch (error) {
    return null;
  }
}

async function checkExposure() {
  // Load config
  const config: Config = {
    chainId: parseInt(process.env.CHAIN_ID || defaultConfig.chainId.toString()),
    rpcUrl: process.env.RPC_URL || defaultConfig.rpcUrl,
    tokenA: process.env.TOKEN_A || process.argv[2] || '',
    tokenB: process.env.TOKEN_B || process.argv[3] || '',
    lpToken: process.env.LP_TOKEN || process.argv[4] || '',
    poolAddress: process.env.POOL_ADDRESS || process.argv[5] || '',
    poolType: (process.env.POOL_TYPE as 'v3' | 'kodiak-island' | 'auto') || 'auto',
    tickLower: process.env.TICK_LOWER ? parseInt(process.env.TICK_LOWER) : undefined,
    tickUpper: process.env.TICK_UPPER ? parseInt(process.env.TICK_UPPER) : undefined,
    positionNFTId: process.env.POSITION_NFT_ID ? parseInt(process.env.POSITION_NFT_ID) : undefined,
    positionManager: process.env.POSITION_MANAGER || undefined,
  };

  // Get your address from private key or direct address
  const privateKey = process.env.PRIVATE_KEY;
  const yourAddress = process.env.YOUR_ADDRESS || (privateKey ? new ethers.Wallet(privateKey).address : process.argv[6] || '');

  if (!yourAddress) {
    console.error('❌ Error: Need YOUR_ADDRESS or PRIVATE_KEY in .env, or provide as argument');
    process.exit(1);
  }

  if (!config.tokenA || !config.tokenB || !config.lpToken || !config.poolAddress) {
    console.error('❌ Error: Missing required parameters');
    console.error('Set: TOKEN_A, TOKEN_B, LP_TOKEN, POOL_ADDRESS');
    process.exit(1);
  }

  console.log('📊 Checking Your LP Position Exposure');
  console.log('==========================================\n');
  console.log('Configuration:');
  console.log(`  Your Address: ${yourAddress}`);
  console.log(`  Chain ID: ${config.chainId}`);
  console.log(`  Token A: ${config.tokenA}`);
  console.log(`  Token B: ${config.tokenB}`);
  console.log(`  LP Token: ${config.lpToken}`);
  console.log(`  Pool Address: ${config.poolAddress}`);
  console.log('');

  const provider = new ethers.JsonRpcProvider(config.rpcUrl);

  try {
    console.log('⏳ Calculating your exposure...\n');
    const exposure = await calculateExposure(config, yourAddress, provider);

    console.log('✅ Your Position Exposure:');
    console.log('─────────────────────────────────────');
    console.log(`LP Token Balance: ${exposure.lpTokenBalance}`);
    console.log('');
    console.log('Token Exposures:');
    console.log(`  Token A: ${exposure.tokenAExposure.formatted}`);
    console.log(`  Token B: ${exposure.tokenBExposure.formatted}`);
    console.log('');

    // Show position status for V3
    if (exposure.positionStatus) {
      console.log('📈 Position Status:');
      console.log('─────────────────────────────────────');
      const status = exposure.positionStatus;
      
      if (status.riskLevel === 'critical') {
        console.log('  ⚠️  CRITICAL: OUT OF RANGE');
        console.log(`  Current price is ${status.priceInRange ? 'above' : 'below'} your range`);
      } else if (status.riskLevel === 'warning') {
        console.log('  ⚠️  WARNING: Near range edge');
      } else {
        console.log('  ✅ IN RANGE: Position is active');
      }
      
      console.log(`  Current Price: ${status.currentPrice.toFixed(6)}`);
      console.log(`  Lower Bound: ${status.lowerPrice.toFixed(6)}`);
      console.log(`  Upper Bound: ${status.upperPrice.toFixed(6)}`);
      console.log(`  Distance to Lower: ${status.distanceToLower.toFixed(2)}%`);
      console.log(`  Distance to Upper: ${status.distanceToUpper.toFixed(2)}%`);
      console.log('');
    }

    if (exposure.recommendation) {
      console.log('💡 Recommendation:');
      console.log(`  ${exposure.recommendation}`);
      console.log('');
    }

    // Show rebalance recommendation
    if (exposure.positionStatus) {
      const { getRebalanceRecommendation } = await import('./src/rebalance');
      const rebalanceRec = getRebalanceRecommendation(
        exposure.positionStatus,
        {
          tokenAExposure: { formatted: exposure.tokenAExposure.formatted },
          tokenBExposure: { formatted: exposure.tokenBExposure.formatted },
        }
      );
      console.log('🔄 Rebalancing Advice:');
      console.log(`  ${rebalanceRec}`);
      console.log('');
    }

    // Calculate USD value if we have prices
    const ensoApiKey = process.env.ENSO_API_KEY;
    if (ensoApiKey) {
      console.log('💰 USD Value:');
      console.log('─────────────────────────────────────');
      const [priceA, priceB] = await Promise.all([
        fetchPriceFromEnso(config.tokenA, config.chainId, ensoApiKey),
        fetchPriceFromEnso(config.tokenB, config.chainId, ensoApiKey),
      ]);

      if (priceA !== null && priceB !== null) {
        const valueA = parseFloat(exposure.tokenAExposure.formatted) * priceA;
        const valueB = parseFloat(exposure.tokenBExposure.formatted) * priceB;
        const totalValue = valueA + valueB;

        console.log(`  Token A Value: ${formatPrice(valueA)}`);
        console.log(`  Token B Value: ${formatPrice(valueB)}`);
        console.log(`  Total Position Value: ${formatPrice(totalValue)}`);
        console.log('');
        console.log('🎯 For Delta Neutral Hedging:');
        console.log(`  Short ${exposure.tokenAExposure.formatted} Token A`);
        console.log(`  (or equivalent in perps to hedge your exposure)`);
      }
    }

  } catch (error) {
    console.error('❌ Error:', error);
    if (error instanceof Error) {
      console.error('Error message:', error.message);
    }
    process.exit(1);
  }
}

checkExposure();
