import type { Asset } from './network.ts'
// Separate, public Testnet listassets records checked December 14, 2026.
export const testCatalog: Asset[] = [
  { name: 'EVRLIGHT_DEMO', amount: '1000', units: 0, reissuable: 1, block_height: 1730045 },
  { name: 'EVRLIGHT_TEST', amount: '1000', units: 0, reissuable: 1, block_height: 1729260 },
  { name: 'EVRLIGHT_DEMO#EvrLight', amount: '1', units: 0, reissuable: 0, block_height: 1730187 },
  { name: 'EVRMOR', amount: '1', units: 0, reissuable: 1, block_height: 30442 },
]
// Public mainnet listassets records checked December 14, 2026. No account, holder, order or price data.
export const catalog: Asset[] = [
  { name: 'EVRUS', amount: '1000000000', units: 0, reissuable: 1, block_height: 1823852 },
  {
    name: 'SATORI',
    amount: '1038896',
    units: 8,
    reissuable: 1,
    block_height: 21933,
    ipfs_hash: 'QmevV2V2mDLThgyRrkC6DV6MyRPWBgRy2Vy3BrfUvLEMBF',
  },
  {
    name: 'MANTICORE/VIP',
    amount: '1000',
    units: 0,
    reissuable: 1,
    block_height: 838675,
    ipfs_hash: 'QmUUmL7mq9HQSaPumsZjG79UqQ3mZhLpiW7ZNvphunuq3G',
  },
  { name: 'RAVENREBELS', amount: '1000', units: 0, reissuable: 1, block_height: 928 },
  {
    name: 'EVRX',
    amount: '10000000000',
    units: 8,
    reissuable: 1,
    block_height: 978781,
    ipfs_hash: 'QmeRuSR4KDF7YP5DDbdMiKumkPcL284JJkeC8bkD5rNwYD',
  },
  { name: 'EVRMORENFT', amount: '4', units: 0, reissuable: 1, block_height: 524709 },
  { name: 'SATORI/SEED', amount: '100000', units: 0, reissuable: 1, block_height: 288542 },
  { name: 'GAME', amount: '100000', units: 0, reissuable: 1, block_height: 2722 },
  { name: 'EVRBAY', amount: '100000', units: 0, reissuable: 1, block_height: 4409 },
  {
    name: 'MANTICORE',
    amount: '1',
    units: 3,
    reissuable: 1,
    block_height: 775725,
    ipfs_hash: 'QmVo5Kk5kNQ7qrDHM6VaYxwnqeHn7udKpRAHTLfMCr8HnA',
  },
  { name: 'EVRITE', amount: '21000000000', units: 8, reissuable: 1, block_height: 43157 },
  { name: 'SATORIEVR', amount: '1100000', units: 8, reissuable: 1, block_height: 1896008 },
  { name: 'GAMES', amount: '100000', units: 0, reissuable: 1, block_height: 2758 },
  { name: 'IPFS', amount: '1', units: 0, reissuable: 1, block_height: 1476 },
  {
    name: 'MANTICORETECHNOLOGIES',
    amount: '1000000',
    units: 3,
    reissuable: 1,
    block_height: 857868,
  },
  {
    name: 'SATORI_CRAB',
    amount: '1000',
    units: 0,
    reissuable: 0,
    block_height: 1112299,
    ipfs_hash: 'QmX29XUihPFnZU89M17YA3MoSQ6eKRTHRs4g81qzY4tYVd',
  },
]
