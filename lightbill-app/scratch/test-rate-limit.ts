import { checkRateLimit } from '../src/lib/rate-limit';

function runRateLimitTest() {
  console.log('🧪 ========================================================');
  console.log('🧪 RUNNING RATE LIMITING UAT');
  console.log('🧪 ========================================================\n');

  const ipKey = 'test-client-ip-address';
  const limit = 5;
  const windowMs = 5000; // 5 seconds

  console.log(`Setting rate limit: ${limit} requests per ${windowMs}ms.`);

  let succeeded = 0;
  let blocked = 0;

  for (let i = 1; i <= 8; i++) {
    const res = checkRateLimit(ipKey, limit, windowMs);
    console.log(`Request #${i}: success = ${res.success}, remaining = ${res.remaining}`);
    if (res.success) {
      succeeded++;
    } else {
      blocked++;
    }
  }

  console.log(`\nResults: Succeeded = ${succeeded}/${limit}, Blocked = ${blocked}`);
  
  if (succeeded === limit && blocked === 3) {
    console.log('✅ Rate limiter works perfectly and blocks excessive requests!');
  } else {
    throw new Error('Rate limiter behavior incorrect');
  }

  console.log('\n🎉 ========================================================');
  console.log('🎉 RATE LIMITING UAT RESULT: ALL PASSED!');
  console.log('🎉 ========================================================');
}

runRateLimitTest();
