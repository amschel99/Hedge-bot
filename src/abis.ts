// ERC20 ABI (minimal)
export const ERC20_ABI = [
  'function decimals() view returns (uint8)',
  'function symbol() view returns (string)',
  'function name() view returns (string)',
  'function totalSupply() view returns (uint256)',
  'function balanceOf(address) view returns (uint256)',
];

// Kodiak Island ABI
export const KODIAK_ISLAND_ABI = [
  'function getUnderlyingBalances() view returns (uint256 amount0Current, uint256 amount1Current)',
  'function totalSupply() view returns (uint256)',
  'function token0() view returns (address)',
  'function token1() view returns (address)',
  'function pool() view returns (address)',
  'function lowerTick() view returns (int24)',
  'function upperTick() view returns (int24)',
];

// Uniswap V3 Pool ABI (minimal)
export const UNISWAP_V3_POOL_ABI = [
  'function token0() view returns (address)',
  'function token1() view returns (address)',
  'function liquidity() view returns (uint128)',
  'function slot0() view returns (uint160 sqrtPriceX96, int24 tick, uint16 observationIndex, uint16 observationCardinality, uint16 observationCardinalityNext, uint8 feeProtocol, bool unlocked)',
  'function positions(bytes32) view returns (uint128 liquidity, uint256 feeGrowthInside0LastX128, uint256 feeGrowthInside1LastX128, uint128 tokensOwed0, uint128 tokensOwed1)',
];

// Uniswap V3 NonfungiblePositionManager ABI (for querying and managing positions)
export const UNISWAP_V3_NFT_POSITION_MANAGER_ABI = [
  'function positions(uint256) view returns (uint96 nonce, address operator, address token0, address token1, uint24 fee, int24 tickLower, int24 tickUpper, uint128 liquidity, uint256 feeGrowthInside0LastX128, uint256 feeGrowthInside1LastX128, uint128 tokensOwed0, uint128 tokensOwed1)',
  'function collect((uint256 tokenId, address recipient, uint128 amount0Max, uint128 amount1Max)) returns (uint256 amount0, uint256 amount1)',
  'function increaseLiquidity((uint256 tokenId, uint256 amount0Desired, uint256 amount1Desired, uint256 amount0Min, uint256 amount1Min, uint256 deadline)) returns (uint128 liquidity, uint256 amount0, uint256 amount1)',
  'function decreaseLiquidity((uint256 tokenId, uint128 liquidity, uint256 amount0Min, uint256 amount1Min, uint256 deadline)) returns (uint256 amount0, uint256 amount1)',
];

// Common V3 Wrapper/Manager ABI patterns
export const V3_WRAPPER_ABI = [
  'function lowerTick() view returns (int24)',
  'function upperTick() view returns (int24)',
  'function tickLower() view returns (int24)',
  'function tickUpper() view returns (int24)',
  'function liquidity() view returns (uint128)',
  'function getReserves() view returns (uint256, uint256)',
  'function totalAssets() view returns (uint256, uint256)',
  'function getTotalAmounts() view returns (uint256, uint256)',
  'function position() view returns (uint128 liquidity, int24 tickLower, int24 tickUpper)',
];
