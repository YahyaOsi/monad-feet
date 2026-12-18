// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;
import "./MonadFeetPriceEnforced.sol";

// Test-only harness. Execute through eth_call; never deploy or publish.
contract PriceTestCreator {
    MonadFeetPriceEnforced public registry;
    bool public rejectPayment;
    bool public callbackBlocked;
    constructor(MonadFeetPriceEnforced r) {
        registry = r;
        r.registerUser("synthetic", "");
        r.setCreatorPrice(100);
    }
    function price(uint256 value) external { registry.setCreatorPrice(value); }
    function reject() external { rejectPayment = true; }
    receive() external payable {
        require(!rejectPayment, "test rejection");
        (bool ok, bytes memory reason) = address(registry).call(
            abi.encodeWithSignature("playFeetGame(uint8)", 1));
        callbackBlocked = !ok && keccak256(reason) == keccak256(
            abi.encodeWithSignature("Error(string)", "MonadFeet: reentrant call"));
    }
}

contract PriceEnforcementChecks {
    receive() external payable {}
    function treasuryRejects() external {
        MonadFeetPriceEnforced r = new MonadFeetPriceEnforced();
        PriceTestCreator creator = new PriceTestCreator(r);
        expectFailure(r, creator, 100, 100);
        require(address(creator).balance == 0, "partial transfer survived");
        require(r.getSubscriptionExpiry(address(this), address(creator)) == 0, "failed transfer granted access");
    }
    function run() external {
        MonadFeetPriceEnforced r = new MonadFeetPriceEnforced();
        PriceTestCreator creator = new PriceTestCreator(r);
        require(r.creatorPrice(address(creator)) == 100, "setter");
        (bool unauthorized,) = address(r).call(abi.encodeCall(r.setCreatorPrice, (200)));
        require(!unauthorized, "unregistered setter");
        expectFailure(r, creator, 1, 100); // underpayment
        expectFailure(r, creator, 101, 100); // overpayment
        creator.price(200);
        expectFailure(r, creator, 100, 100); // price changed before mining
        creator.price(100);
        uint256 treasuryBefore = r.feeRecipient().balance;
        r.subscribe{value: 100}(address(creator), 100);
        require(address(creator).balance == 88, "creator split");
        require(r.feeRecipient().balance == treasuryBefore + 12, "treasury split");
        require(creator.callbackBlocked(), "cross function callback not blocked");
        uint256 expiry = r.getSubscriptionExpiry(address(this), address(creator));
        require(expiry == block.timestamp + 30 days, "expiry");
        creator.price(0);
        expectFailure(r, creator, 100, 100);
        require(r.isSubscribed(address(this), address(creator)), "pause revoked access");
        creator.price(100);
        creator.reject();
        expectFailure(r, creator, 100, 100);
        require(r.getSubscriptionExpiry(address(this), address(creator)) == expiry, "revert changed expiry");
        require(address(creator).balance == 88, "revert changed funds");
        (bool legacy,) = address(r).call{value:100}(abi.encodeWithSignature("subscribe(address)", address(creator)));
        require(!legacy, "legacy selector accepted");
    }
    function expectFailure(MonadFeetPriceEnforced r, PriceTestCreator c, uint256 value, uint256 expected) private {
        (bool ok,) = address(r).call{value:value}(abi.encodeCall(r.subscribe,(address(c),expected)));
        require(!ok,"invalid payment accepted");
    }
}
