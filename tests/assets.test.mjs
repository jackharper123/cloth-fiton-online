import test from 'node:test';
import assert from 'node:assert/strict';
import { assetUrl } from '../src/assets.ts';

test('bundled files resolve under the GitHub Pages project directory', () => {
  for (const file of [
    'models/female.glb',
    '/wardrobe/sweater.obj',
    'clo/catsuit.zpac',
    'fiton.svg',
  ]) {
    assert.equal(
      assetUrl(file, '/cloth-fiton-online/'),
      '/cloth-fiton-online/' + file.replace(/^\//, ''),
    );
  }
  assert.equal(assetUrl('', '/cloth-fiton-online/'), '/cloth-fiton-online/');
  assert.equal(assetUrl('wardrobe/dress.obj'), '/wardrobe/dress.obj');
});
