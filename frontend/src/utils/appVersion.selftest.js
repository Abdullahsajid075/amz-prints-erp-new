import assert from 'node:assert/strict';
import { scriptInPage } from './appVersion.js';

assert.equal(scriptInPage('<script type="module" crossorigin src="/assets/index-a1.js"></script>'), '/assets/index-a1.js');
assert.equal(scriptInPage('<p>Maintenance</p>'), '');
console.log('appVersion self-test passed');
