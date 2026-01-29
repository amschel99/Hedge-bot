import 'dotenv/config';
import { ethers } from 'ethers';
import { Config, defaultConfig } from './src/config';
import { calculateExposure } from './src/exposure';
import { createV3RebalancePlan, executeV3Rebalance, V3RebalanceOptions } from './src/v3-rebalance';

async function rebalanceV3() {
  // Load config
  const config: Config = {
    chainId: parseInt(process.env.CHAIN_ID || defaultConfig.chainId.toString()),
    rpcUrl: process.env.RPC_URL || defaultConfig.rpcUrl,
    tokenA: process.env.TOKEN_A || '',
    tokenB: process.env.TOKEN_B || '',
    lpToken: process.env.LP_TOKEN || '',
    poolAddress: process.env.POOL_ADDRESS || '',
    poolType: 'v3',
    tickLower: process.env.TICK_LOWER ? parseInt(process.env.TICK_LOWER) : undefined,
    tickUpper: process.env.TICK_UPPER ? parseInt(process.env.TICK_UPPER) : undefined,
    positionNFTId: process.env.POSITION_NFT_ID ? parseInt(process.env.POSITION_NFT_ID) : undefined,
    positionManager: process.env.POSITION_MANAGER || undefined,
  };

  const privateKey = process.env.PRIVATE_KEY;
  if (!privateKey) {
    console.error('❌ Error: PRIVATE_KEY required in .env');
    process.exit(1);
  }

  if (!config.positionNFTId || !config.positionManager) {
    console.error('❌ Error: POSITION_NFT_ID and POSITION_MANAGER required for V3 rebalancing');
    process.exit(1);
  }

  const provider = new ethers.JsonRpcProvider(config.rpcUrl);
  const wallet = new ethers.Wallet(privateKey, provider);
  const yourAddress = wallet.address;

  console.log('🔄 V3 Position Rebalancing');
  console.log('==========================================\n');
  console.log(`Your Address: ${yourAddress}`);
  console.log(`Position NFT ID: ${config.positionNFTId}`);
  console.log(`Position Manager: ${config.positionManager}`);
  console.log('');

  // Check current exposure
  console.log('📊 Current Position:');
  const exposure = await calculateExposure(config, yourAddress, provider);
  console.log(`  LP Balance: ${exposure.lpTokenBalance}`);
  console.log(`  Token A Exposure: ${exposure.tokenAExposure.formatted}`);
  console.log(`  Token B Exposure: ${exposure.tokenBExposure.formatted}`);
  
  if (exposure.positionStatus) {
    const status = exposure.positionStatus;
    console.log(`  Status: ${status.riskLevel === 'critical' ? 'OUT OF RANGE' : status.riskLevel === 'warning' ? 'NEAR EDGE' : 'IN RANGE'}`);
    console.log(`  Current Price: ${status.currentPrice.toFixed(6)}`);
    console.log(`  Range: [${status.lowerPrice.toFixed(6)}, ${status.upperPrice.toFixed(6)}]`);
  }
  console.log('');

  // Parse rebalance options from env or args
  const rebalanceOptions: V3RebalanceOptions = {};

  // Collect fees
  if (process.env.COLLECT_FEES === 'true') {
    rebalanceOptions.collectFees = true;
  }

  // Decrease liquidity
  if (process.env.DECREASE_LIQUIDITY) {
    rebalanceOptions.decreaseLiquidity = true;
    rebalanceOptions.liquidityAmount = BigInt(process.env.DECREASE_LIQUIDITY);
  }

  // Increase liquidity
  if (process.env.INCREASE_LIQUIDITY === 'true') {
    rebalanceOptions.increaseLiquidity = true;
    if (process.env.AMOUNT0_DESIRED) {
      rebalanceOptions.amount0Desired = BigInt(process.env.AMOUNT0_DESIRED);
    }
    if (process.env.AMOUNT1_DESIRED) {
      rebalanceOptions.amount1Desired = BigInt(process.env.AMOUNT1_DESIRED);
    }
  }

  // Change range
  if (process.env.NEW_TICK_LOWER && process.env.NEW_TICK_UPPER) {
    rebalanceOptions.newTickLower = parseInt(process.env.NEW_TICK_LOWER);
    rebalanceOptions.newTickUpper = parseInt(process.env.NEW_TICK_UPPER);
  }

  // Check if any action specified
  if (!rebalanceOptions.collectFees && !rebalanceOptions.decreaseLiquidity && 
      !rebalanceOptions.increaseLiquidity && !rebalanceOptions.newTickLower) {
    console.log('💡 No rebalance action specified. Available options:');
    console.log('');
    console.log('1. Collect fees:');
    console.log('   COLLECT_FEES=true npm run rebalance:v3');
    console.log('');
    console.log('2. Decrease liquidity:');
    console.log('   DECREASE_LIQUIDITY=1000000000000000000 npm run rebalance:v3');
    console.log('');
    console.log('3. Increase liquidity:');
    console.log('   INCREASE_LIQUIDITY=true AMOUNT0_DESIRED=1000000 AMOUNT1_DESIRED=2000000 npm run rebalance:v3');
    console.log('');
    console.log('4. Change range:');
    console.log('   NEW_TICK_LOWER=-100 NEW_TICK_UPPER=100 npm run rebalance:v3');
    console.log('');
    console.log('⚠️  By default, runs in DRY RUN mode. Set DRY_RUN=false to execute.');
    process.exit(0);
  }

  // Create plan
  const plan = await createV3RebalancePlan(config, yourAddress, rebalanceOptions, provider);
  if (!plan) {
    console.error('❌ Could not create rebalance plan');
    process.exit(1);
  }

  console.log('📋 Rebalance Plan:');
  plan.steps.forEach((step, i) => console.log(`  ${step}`));
  console.log('');

  // Execute (or dry run)
  const dryRun = process.env.DRY_RUN !== 'false';
  if (dryRun) {
    console.log('🔍 DRY RUN MODE - No transactions will be sent');
    console.log('   Set DRY_RUN=false to execute\n');
  } else {
    console.log('⚠️  EXECUTING REBALANCE - This will send transactions!');
    console.log('   Press Ctrl+C to cancel (waiting 5 seconds)...\n');
    await new Promise(resolve => setTimeout(resolve, 5000));
  }

  const result = await executeV3Rebalance(
    config,
    privateKey,
    rebalanceOptions,
    provider,
    dryRun
  );

  if (result.success) {
    console.log(`✅ ${result.message}`);
    if (result.txHash) {
      console.log(`   Transaction: ${result.txHash}`);
    }
  } else {
    console.error(`❌ ${result.message}`);
    process.exit(1);
  }
}

rebalanceV3();
