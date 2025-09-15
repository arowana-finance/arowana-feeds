import { createPublicClient, http, encodePacked, parseUnits, hexToBytes } from 'viem';

const VWAP_PRICE_URL =
    'https://raw.githubusercontent.com/arowana-finance/arowana-data/main/arw_price/price_vwap.jsonl';
const RPC_URL = 'https://sepolia-rollup.arbitrum.io/rpc';
const CONTRACT_ADDRESS = '0x52bCA4564b47F8ae73fAD78db32dC3BEA3e5D1c3';
const ORACLE_DECIMALS = 8;

const abi = [
    {
        inputs: [],
        name: 'latestAnswer',
        outputs: [
            {
                internalType: 'int256',
                name: '',
                type: 'int256',
            },
        ],
        stateMutability: 'view',
        type: 'function',
    },
    {
        inputs: [],
        name: 'latestRound',
        outputs: [
            {
                internalType: 'uint256',
                name: '',
                type: 'uint256',
            },
        ],
        stateMutability: 'view',
        type: 'function',
    },
    {
        inputs: [],
        name: 'latestTimestamp',
        outputs: [
            {
                internalType: 'uint256',
                name: '',
                type: 'uint256',
            },
        ],
        stateMutability: 'view',
        type: 'function',
    },
];

function parseJSONL(jsonl) {
    return jsonl
        .split(/\r?\n/)
        .map((l) => l.trim())
        .filter(Boolean)
        .map((l) => JSON.parse(l));
}

function chunk(arr, size) {
    return [...Array(Math.ceil(arr.length / size))].map((_, i) => arr.slice(size * i, size + size * i));
}

const client = createPublicClient({ transport: http(RPC_URL) });

const dataFeedTimestamp = await (async () => {
    try {
        const ts = await client.readContract({
            address: CONTRACT_ADDRESS,
            abi,
            functionName: 'latestTimestamp',
            args: [],
        });
        return Number(ts);
    } catch {
        return 10000000000000;
    }
})();

const vwapPrices = await (async () => {
    try {
        const resp = await fetch(VWAP_PRICE_URL);
        if (!resp.ok) return [];
        return parseJSONL(await resp.text());
    } catch {
        return [];
    }
})();

// -------------------- 데이터 전처리 --------------------
// - 피드의 최신 timestamp 이후의 레코드만 추림
// - price → ORACLE_DECIMALS 스케일 bigint (parseUnits)
// - timestamp → BigInt
// - on-chain handleResponse가 (uint64 answer, uint64 timestamp) 순서로 읽으므로 그 순서로 push
const { nums } = vwapPrices
    .filter((p) => p.timestamp > dataFeedTimestamp)
    .reduce(
        (acc, curr) => {
            const priceScaled = parseUnits(
                Number(curr.price.toFixed(ORACLE_DECIMALS)).toString(),
                ORACLE_DECIMALS,
            );

            const ts = BigInt(curr.timestamp);

            acc.prices.push(priceScaled);
            acc.timestamps.push(ts);
            acc.nums.push(priceScaled, ts);
            return acc;
        },
        { prices: [], timestamps: [], nums: [] },
    );

if (!nums.length) {
    // ethers.getBytes('0x01') 대체 → viem hexToBytes
    return hexToBytes('0x01');
}

const firstFour = chunk(nums, 4)[0];

const types = firstFour.map(() => 'uint64');
const encodedHex = encodePacked(types, firstFour);
return hexToBytes(encodedHex);
