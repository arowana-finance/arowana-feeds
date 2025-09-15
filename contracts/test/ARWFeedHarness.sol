// SPDX-License-Identifier: MIT
pragma solidity ^0.8.20;

/**
 * @title ARWFeedHarness (TEST ONLY)
 * @notice
 * 제공하는 외부 래퍼
 *  - testHandleResponse(bytes): 내부 handleResponse(bytes)를 호출
 *  - checkUpkeepWrapper(): 내부 _checkUpkeepCondition()을 읽기(view)로 호출
 *
 */
import { ARWFeed } from '../oracles/ARWFeed.sol';

contract ARWFeedHarness is ARWFeed {
    /// @dev 내부 handleResponse를 외부에서 직접 호출할 수 있게 래핑
    function testHandleResponse(bytes memory resp) external {
        handleResponse(resp);
    }

    /// @dev 내부 _checkUpkeepCondition 결과를 조회
    function checkUpkeepWrapper() external view returns (bool) {
        return _checkUpkeepCondition();
    }
}
