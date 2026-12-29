import assert from 'node:assert';

const BASE = 'http://localhost:8000/api/v1';

async function request(path, opts = {}) {
  const res = await fetch(`${BASE}${path}`, {
    headers: {
      'Content-Type': 'application/json',
      ...(opts.token ? { Authorization: `Bearer ${opts.token}` } : {}),
      ...opts.headers,
    },
    ...opts,
  });
  const data = await res.json().catch(() => null);
  return { status: res.status, ok: res.ok, data };
}

async function main() {
  console.log('🚀 Starting 9-Service Precision Targeting Verification...\n');

  // 1. Login as Admin
  const loginRes = await request('/auth/staff/login', {
    method: 'POST',
    body: JSON.stringify({
      email: 'admin@anytymfly.test',
      password: 'Admin#12345678',
    }),
  });
  assert(loginRes.ok, `Admin login failed: ${JSON.stringify(loginRes.data)}`);
  const token = loginRes.data.accessToken ?? loginRes.data.tokens?.accessToken;
  console.log('✅ 1. Admin authenticated successfully');

  // 2. Create and publish IndiGo Domestic Flight Offer (FLY2500)
  const createFlightOffer = await request('/admin/offers/cards', {
    method: 'POST',
    token,
    body: JSON.stringify({
      service: 'flights',
      title: 'Fly High Special: Flat ₹2,500 off on Domestic Flights',
      subtitle: 'Exclusive for IndiGo domestic routes',
      couponCode: 'FLY2500',
      discountKind: 'FLAT',
      discountValue: 2500,
      highlight: 'Flat ₹2,500 off',
      targetingRules: {
        eligibleCarriers: ['6E'],
        flightScope: 'DOMESTIC_ONLY',
        eligibleCabins: ['ECONOMY'],
      },
    }),
  });
  assert(createFlightOffer.ok, `Create flight offer failed: ${JSON.stringify(createFlightOffer.data)}`);
  console.log('✅ 2. Flight Offer created with IndiGo (6E) + DOMESTIC_ONLY targeting');

  // Verify coupon was created & synced with targetingRules
  const couponRes = await request('/admin/offers/coupons', { token });
  const flyCoupon = couponRes.data.find((c) => c.code === 'FLY2500');
  assert(flyCoupon, 'FLY2500 coupon was not found in coupon registry');
  assert.deepStrictEqual(flyCoupon.targetingRules, {
    eligibleCarriers: ['6E'],
    flightScope: 'DOMESTIC_ONLY',
    eligibleCabins: ['ECONOMY'],
  });
  console.log('✅ 3. Coupon synchronized into financial ledger with targetingRules intact');

  // Activate coupon for checkout evaluation if not already active
  if (!flyCoupon.active) {
    await request(`/admin/offers/coupons/${flyCoupon.id}/active`, {
      method: 'PUT',
      token,
      body: JSON.stringify({ active: true }),
    });
  }

  // 3. Test Preview: IndiGo Domestic Flight (SHOULD PASS)
  const passRes = await request('/offers/preview', {
    method: 'POST',
    body: JSON.stringify({
      couponCode: 'FLY2500',
      items: [
        {
          productType: 'FLIGHT',
          productId: 'SUPPLIER-FLIGHT-001',
          amountPaise: 800000, // ₹8,000
          metadata: {
            carrierCode: '6E',
            isDomestic: true,
            cabinClass: 'ECONOMY',
          },
        },
      ],
    }),
  });
  assert.strictEqual(passRes.status, 200);
  assert.strictEqual(passRes.data.applied.length, 1, 'Expected FLY2500 to be applied');
  assert.strictEqual(passRes.data.totalDiscountPaise, 250000, 'Expected ₹2,500 discount');
  console.log('✅ 4. [PASS] IndiGo domestic economy flight eligible: ₹2,500 discount applied');

  // 4. Test Preview: Air India Domestic Flight (CARRIER MISMATCH -> SHOULD REJECT)
  const rejectAirIndia = await request('/offers/preview', {
    method: 'POST',
    body: JSON.stringify({
      couponCode: 'FLY2500',
      items: [
        {
          productType: 'FLIGHT',
          productId: 'SUPPLIER-FLIGHT-002',
          amountPaise: 950000,
          metadata: {
            carrierCode: 'AI',
            isDomestic: true,
            cabinClass: 'ECONOMY',
          },
        },
      ],
    }),
  });
  assert.strictEqual(rejectAirIndia.data.applied.length, 0);
  assert.strictEqual(rejectAirIndia.data.rejected.length, 1);
  assert(
    rejectAirIndia.data.rejected[0].reason.includes('Offer valid only on 6E flights'),
    `Unexpected reason: ${rejectAirIndia.data.rejected[0].reason}`,
  );
  console.log(`✅ 5. [PREVENTED LEAKAGE] Air India flight rejected: "${rejectAirIndia.data.rejected[0].reason}"`);

  // 5. Test Preview: IndiGo International Flight (SCOPE MISMATCH -> SHOULD REJECT)
  const rejectIntl = await request('/offers/preview', {
    method: 'POST',
    body: JSON.stringify({
      couponCode: 'FLY2500',
      items: [
        {
          productType: 'FLIGHT',
          productId: 'SUPPLIER-FLIGHT-003',
          amountPaise: 2500000,
          metadata: {
            carrierCode: '6E',
            isDomestic: false,
            flightScope: 'INTERNATIONAL',
            cabinClass: 'ECONOMY',
          },
        },
      ],
    }),
  });
  assert.strictEqual(rejectIntl.data.applied.length, 0);
  assert.strictEqual(rejectIntl.data.rejected.length, 1);
  assert(
    rejectIntl.data.rejected[0].reason.includes('domestic flights'),
    `Unexpected reason: ${rejectIntl.data.rejected[0].reason}`,
  );
  console.log(`✅ 6. [PREVENTED LEAKAGE] International flight rejected: "${rejectIntl.data.rejected[0].reason}"`);

  // 6. Test Hotel Star Rating & Nights Targeting (HOTEL4STAR)
  const createHotelCoupon = await request('/admin/offers/coupons', {
    method: 'POST',
    token,
    body: JSON.stringify({
      code: 'HOTEL4STAR',
      description: 'Luxury Getaway: 20% off 4★+ hotels',
      kind: 'PERCENT',
      valueBps: 2000, // 20%
      productTypes: ['HOTEL', 'ROOM_TYPE'],
      validFrom: new Date().toISOString(),
      targetingRules: {
        minStarRating: 4,
        minNights: 2,
        eligibleCities: ['Goa', 'Mumbai'],
      },
    }),
  });
  if (!createHotelCoupon.ok && createHotelCoupon.status !== 409) {
    throw new Error(`Create hotel coupon failed: ${JSON.stringify(createHotelCoupon.data)}`);
  }

  // Ensure HOTEL4STAR is active
  const curCoupons = await request('/admin/offers/coupons', { token });
  const hotelCoupon = curCoupons.data.find((c) => c.code === 'HOTEL4STAR');
  if (hotelCoupon && !hotelCoupon.active) {
    await request(`/admin/offers/coupons/${hotelCoupon.id}/active`, {
      method: 'PUT',
      token,
      body: JSON.stringify({ active: true }),
    });
  }

  // 3-star hotel -> Should reject
  const reject3Star = await request('/offers/preview', {
    method: 'POST',
    body: JSON.stringify({
      couponCode: 'HOTEL4STAR',
      items: [
        {
          productType: 'HOTEL',
          productId: 'HOTEL-3S',
          amountPaise: 600000,
          metadata: { starRating: 3, nights: 2, city: 'Goa' },
        },
      ],
    }),
  });
  assert(reject3Star.data.rejected[0]?.reason.includes('4+ star'), `Expected 4+ star reject reason, got: ${JSON.stringify(reject3Star.data)}`);
  console.log(`✅ 7. [HOTEL TARGETING] 3★ property rejected: "${reject3Star.data.rejected[0].reason}"`);

  // 4-star hotel 1 night -> Should reject
  const reject1Night = await request('/offers/preview', {
    method: 'POST',
    body: JSON.stringify({
      couponCode: 'HOTEL4STAR',
      items: [
        {
          productType: 'HOTEL',
          productId: 'HOTEL-4S',
          amountPaise: 800000,
          metadata: { starRating: 4, nights: 1, city: 'Goa' },
        },
      ],
    }),
  });
  assert(reject1Night.data.rejected[0]?.reason.includes('2 nights'), `Expected 2 nights reject reason, got: ${JSON.stringify(reject1Night.data)}`);
  console.log(`✅ 8. [HOTEL TARGETING] 1-night stay rejected: "${reject1Night.data.rejected[0].reason}"`);

  // 5-star hotel 3 nights in Goa -> Should pass!
  const passHotel = await request('/offers/preview', {
    method: 'POST',
    body: JSON.stringify({
      couponCode: 'HOTEL4STAR',
      items: [
        {
          productType: 'HOTEL',
          productId: 'HOTEL-5S',
          amountPaise: 2000000, // ₹20,000
          metadata: { starRating: 5, nights: 3, city: 'Goa' },
        },
      ],
    }),
  });
  assert.strictEqual(passHotel.data.applied.length, 1);
  assert.strictEqual(passHotel.data.totalDiscountPaise, 400000); // 20% of 20,000 = ₹4,000
  console.log('✅ 9. [HOTEL TARGETING PASS] 5★ 3-night Goa stay accepted: ₹4,000 discount applied');

  // 7. Test Cabs Outstation Targeting (CABOUT)
  const createCabCoupon = await request('/admin/offers/coupons', {
    method: 'POST',
    token,
    body: JSON.stringify({
      code: 'CABOUT',
      description: 'Outstation trips only: Flat ₹500 off',
      kind: 'FLAT',
      flatPaise: 50000,
      productTypes: ['CAB', 'SERVICE'],
      validFrom: new Date().toISOString(),
      targetingRules: {
        cabTripTypes: ['OUTSTATION'],
      },
    }),
  });
  if (!createCabCoupon.ok && createCabCoupon.status !== 409) {
    throw new Error(`Create cab coupon failed: ${JSON.stringify(createCabCoupon.data)}`);
  }

  // Ensure CABOUT is active
  const cabCoupon = curCoupons.data.find((c) => c.code === 'CABOUT');
  if (cabCoupon && !cabCoupon.active) {
    await request(`/admin/offers/coupons/${cabCoupon.id}/active`, {
      method: 'PUT',
      token,
      body: JSON.stringify({ active: true }),
    });
  }

  const rejectLocalCab = await request('/offers/preview', {
    method: 'POST',
    body: JSON.stringify({
      couponCode: 'CABOUT',
      items: [
        {
          productType: 'CAB',
          productId: 'CAB-001',
          amountPaise: 150000,
          metadata: { tripType: 'AIRPORT' },
        },
      ],
    }),
  });
  assert(rejectLocalCab.data.rejected[0]?.reason.includes('OUTSTATION'), `Expected OUTSTATION reject, got: ${JSON.stringify(rejectLocalCab.data)}`);
  console.log(`✅ 10. [CAB TARGETING] Airport transfer rejected: "${rejectLocalCab.data.rejected[0].reason}"`);

  const passOutstationCab = await request('/offers/preview', {
    method: 'POST',
    body: JSON.stringify({
      couponCode: 'CABOUT',
      items: [
        {
          productType: 'CAB',
          productId: 'CAB-002',
          amountPaise: 450000,
          metadata: { tripType: 'OUTSTATION' },
        },
      ],
    }),
  });
  assert.strictEqual(passOutstationCab.data.applied.length, 1);
  assert.strictEqual(passOutstationCab.data.totalDiscountPaise, 50000);
  console.log('✅ 11. [CAB TARGETING PASS] Outstation trip accepted: ₹500 discount applied');

  // 8. Test Bus Operator Targeting (Zingbus only)
  const createBusCoupon = await request('/admin/offers/coupons', {
    method: 'POST',
    token,
    body: JSON.stringify({
      code: 'ZING150',
      description: 'Zingbus Special: Flat ₹150 off',
      kind: 'FLAT',
      flatPaise: 15000,
      productTypes: ['BUS', 'SERVICE'],
      validFrom: new Date().toISOString(),
      targetingRules: {
        busOperators: ['Zingbus'],
        eligibleSectors: ['DEL-JAI'],
      },
    }),
  });
  if (!createBusCoupon.ok && createBusCoupon.status !== 409) {
    throw new Error(`Create bus coupon failed: ${JSON.stringify(createBusCoupon.data)}`);
  }

  const busCoupon = curCoupons.data.find((c) => c.code === 'ZING150');
  if (busCoupon && !busCoupon.active) {
    await request(`/admin/offers/coupons/${busCoupon.id}/active`, {
      method: 'PUT',
      token,
      body: JSON.stringify({ active: true }),
    });
  }

  // IntrCity bus -> SHOULD REJECT (operator mismatch)
  const rejectIntrCity = await request('/offers/preview', {
    method: 'POST',
    body: JSON.stringify({
      couponCode: 'ZING150',
      items: [
        {
          productType: 'BUS',
          productId: 'BUS-INTRCITY-01',
          amountPaise: 90000,
          metadata: { operator: 'IntrCity SmartBus', sector: 'DEL-JAI' },
        },
      ],
    }),
  });
  assert(rejectIntrCity.data.rejected[0]?.reason.includes('Zingbus'), `Expected Zingbus reject, got: ${JSON.stringify(rejectIntrCity.data)}`);
  console.log(`✅ 12. [BUS OPERATOR TARGETING] IntrCity bus rejected: "${rejectIntrCity.data.rejected[0].reason}"`);

  // Zingbus on different sector (BLR-HYD) -> SHOULD REJECT (route mismatch)
  const rejectSector = await request('/offers/preview', {
    method: 'POST',
    body: JSON.stringify({
      couponCode: 'ZING150',
      items: [
        {
          productType: 'BUS',
          productId: 'BUS-ZING-02',
          amountPaise: 110000,
          metadata: { operator: 'Zingbus', sector: 'BLR-HYD' },
        },
      ],
    }),
  });
  assert(rejectSector.data.rejected[0]?.reason.includes('routes'), `Expected route reject, got: ${JSON.stringify(rejectSector.data)}`);
  console.log(`✅ 13. [BUS ROUTE TARGETING] Wrong route rejected: "${rejectSector.data.rejected[0].reason}"`);

  // Zingbus on DEL-JAI -> SHOULD PASS!
  const passZingbus = await request('/offers/preview', {
    method: 'POST',
    body: JSON.stringify({
      couponCode: 'ZING150',
      items: [
        {
          productType: 'BUS',
          productId: 'BUS-ZING-01',
          amountPaise: 95000,
          metadata: { operator: 'Zingbus Express', sector: 'DEL-JAI' },
        },
      ],
    }),
  });
  assert.strictEqual(passZingbus.data.applied.length, 1);
  assert.strictEqual(passZingbus.data.totalDiscountPaise, 15000);
  console.log('✅ 14. [BUS OPERATOR PASS] Zingbus on DEL-JAI accepted: ₹150 discount applied');

  console.log('\n🎉 ALL 14 TESTS PASSED! Strict operator-level & route-level enforcement verified.');
}

main().catch((err) => {
  console.error('\n❌ Test failed:', err);
  process.exit(1);
});
