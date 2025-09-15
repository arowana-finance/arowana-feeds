import { expect } from 'chai';
import hre from 'hardhat';
import { getAddress, type Address, toHex, concatHex, WalletClient, parseGwei } from 'viem';
import { encodePairsToBytes, getClients, getTimestamp, setTimeTravel, timeTravel } from './helpers.js';
import { loadFixture } from '@nomicfoundation/hardhat-toolbox/network-helpers.js';

const fixtureData = {
    description: 'ARW / USD',
    upkeepInterval: 60, // 체인링크 쪽 체크 주기(초) (예시)
    upkeepRateInterval: 60, // 레이트 제한 간격(초)
    upkeepRateCap: 10, // 해당 간격 당 허용 호출 수
    maxBaseGasPrice: 50, // 베이스 가스 가격 상한(wei)
    updateInterval: 30, // 온체인 강제 최소 업데이트 간격(초)
    changeUpdateInterval: 10, // 온체인 강제 최소 업데이트 간격(초)
    setInterval: 123,
};

describe('ARWFeed (hardhat-viem)', () => {
    async function fixture() {
        const {
            upkeepInterval,
            upkeepRateInterval,
            upkeepRateCap,
            maxBaseGasPrice,
            updateInterval,
            description,
        } = fixtureData;
        const { owner, bob } = await getClients();

        const feed = await hre.viem.deployContract('ARWFeedHarness');

        await feed.write.initializeARWFeedInfo(
            [
                owner.account.address,
                owner.account.address,
                description,
                bob.account.address,
                bob.account.address,
                upkeepInterval,
                upkeepRateInterval,
                parseGwei(String(upkeepRateCap)),
                maxBaseGasPrice,
                updateInterval,
            ],
            { account: owner.account },
        );

        return { owner, other: bob, feed };
    }

    it('초기화(initializeARWFeedInfo) & onlyOwner(setInterval) 검증', async () => {
        const { owner, other, feed } = await loadFixture(fixture);
        const { setInterval } = fixtureData;

        let nonOwnerFailed = false;
        try {
            await feed.write.setInterval([setInterval], { account: other.account });
        } catch {
            nonOwnerFailed = true;
        }
        expect(nonOwnerFailed, 'non-owner setInterval should revert').to.eq(true);
        await feed.write.setInterval([setInterval], { account: owner.account });

        const interval = (await feed.read.updateInterval()) as bigint;
        expect(interval).to.eq(BigInt(setInterval));
    });

    it('handleResponse(bytes): 페어 일괄 반영 & 중복 무시', async () => {
        const { owner, other } = await loadFixture(fixture);
        const {
            description,
            upkeepInterval,
            upkeepRateInterval,
            upkeepRateCap,
            maxBaseGasPrice,
            changeUpdateInterval,
        } = fixtureData;

        const feed = await hre.viem.deployContract('ARWFeedHarness');

        await feed.write.initializeARWFeedInfo(
            [
                owner.account!.address,
                owner.account!.address,
                description,
                other.account!.address,
                other.account!.address,
                upkeepInterval,
                upkeepRateInterval,
                upkeepRateCap,
                maxBaseGasPrice,
                changeUpdateInterval, // updateInterval=10초
            ],
            { account: owner.account },
        );

        const now = BigInt(await getTimestamp());
        const pairs = [
            { answer: 1_000_000_000n, timestamp: now + 1n }, // 10^9 스케일 예시
            { answer: 1_050_000_000n, timestamp: now + 2n },
            { answer: 1_040_000_000n, timestamp: now + 3n },
        ];
        const packed = encodePairsToBytes(pairs);
        await feed.write.testHandleResponse([packed], { account: owner.account });

        // DataFeed가 제공하는 최신 값/타임스탬프 getter가 있다고 가정
        // (여기선 artifacts 기반으로 viem가 바인딩하므로 feed.read.latestAnswer/ latestTimestamp 사용)
        const latestAnswer = (await feed.read.latestAnswer()) as bigint;
        const latestTimestamp = (await feed.read.latestTimestamp()) as bigint;

        expect(latestAnswer).to.eq(1_040_000_000n);
        expect(latestTimestamp).to.eq(now + 3n);

        // 같은 (answer, timestamp) 중복 반영 시도 → 무시되어야 함
        await feed.write.testHandleResponse(
            [encodePairsToBytes([{ answer: 1_040_000_000n, timestamp: now + 3n }])],
            { account: owner.account },
        );

        // 값 변화 없음 확인
        const latestAnswer2 = (await feed.read.latestAnswer()) as bigint;
        const latestTimestamp2 = (await feed.read.latestTimestamp()) as bigint;

        expect(latestAnswer2).to.eq(latestAnswer);
        expect(latestTimestamp2).to.eq(latestTimestamp);
    });

    it('checkUpkeepWrapper(): updateInterval 기반 gating 동작', async () => {
        const { owner, other } = await loadFixture(fixture);
        const {
            description,
            upkeepInterval,
            upkeepRateInterval,
            upkeepRateCap,
            maxBaseGasPrice,
            updateInterval,
            changeUpdateInterval,
        } = fixtureData;

        const feed = await hre.viem.deployContract('ARWFeedHarness');

        // updateInterval=20초로 설정
        await feed.write.initializeARWFeedInfo(
            [
                owner.account!.address,
                owner.account!.address,
                description,
                other.account!.address,
                other.account!.address,
                upkeepInterval,
                upkeepRateInterval,
                upkeepRateCap,
                maxBaseGasPrice,
                updateInterval + changeUpdateInterval, // updateInterval=40초
            ],
            { account: owner.account },
        );

        // 최초엔 수동으로 한 번 handleResponse를 실행해서 latestTimestamp를 찍는다.
        const currentTime = await getTimestamp();
        await feed.write.testHandleResponse(
            [encodePairsToBytes([{ answer: 123n, timestamp: currentTime }])],
            { account: owner.account },
        );
        // 직후(같은 블록/타임)에는 updateInterval 미충족 → false 여야 함
        const upkeepNeeded0 = await feed.read.checkUpkeepWrapper();
        expect(upkeepNeeded0).to.eq(false);

        // EVM 시간 20초 증가 (아직 20초 미만)
        await timeTravel(20);
        const upkeepNeeded1 = await feed.read.checkUpkeepWrapper();
        expect(upkeepNeeded1).to.eq(false);

        // 추가로 21초 증가 → 총 41초 경과 (40초 초과) → true
        await timeTravel(21);
        const upkeepNeeded2 = await feed.read.checkUpkeepWrapper();
        expect(upkeepNeeded2).to.eq(true);
    });

    it('여러 라운드를 순차로 ingestion하면 최신값이 마지막 페어로 갱신되는지', async () => {
        const { owner, other } = await loadFixture(fixture);
        const {
            description,
            upkeepInterval,
            upkeepRateInterval,
            upkeepRateCap,
            maxBaseGasPrice,
            changeUpdateInterval,
        } = fixtureData;

        const feed = await hre.viem.deployContract('ARWFeedHarness');

        await feed.write.initializeARWFeedInfo(
            [
                owner.account!.address,
                owner.account!.address,
                description,
                other.account!.address,
                other.account!.address,
                upkeepInterval,
                upkeepRateInterval,
                upkeepRateCap,
                maxBaseGasPrice,
                changeUpdateInterval, // updateInterval=10초
            ],
            { account: owner.account },
        );

        const base = BigInt(await getTimestamp());
        await feed.write.testHandleResponse(
            [
                encodePairsToBytes([
                    { answer: 10n, timestamp: base + 1n },
                    { answer: 11n, timestamp: base + 2n },
                ]),
            ],
            { account: owner.account },
        );

        expect(await feed.read.latestAnswer()).to.eq(11n);
        expect(await feed.read.latestTimestamp()).to.eq(base + 2n);

        await feed.write.testHandleResponse(
            [
                encodePairsToBytes([
                    { answer: 12n, timestamp: base + 10n },
                    { answer: 13n, timestamp: base + 11n },
                ]),
            ],
            { account: owner.account },
        );

        expect(await feed.read.latestAnswer()).to.eq(13n);
        expect(await feed.read.latestTimestamp()).to.eq(base + 11n);
    });
});
