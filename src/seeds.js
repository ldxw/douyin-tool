// Guest cookie jars. Each was minted from a clean browser visit (no login).
// UIFID_TEMP/ttwid are valid for roughly a year; refresh with scripts/mint-seeds.mjs.
// Keep this file private: these are anonymous session credentials, not accounts.
export const SEEDS = [
  {
    "id": "seed0",
    "ttwid": "1%7CpBBivCw8Xi3WGldvsy3_qawK9ZnNbqiHfhGWvcF-GCo%7C1798461752%7C63fe51679be2d0a79497437343752356393b7093e5ee0407ac2cd9fa187afc22",
    "uifid": "599531c2d0c6d0ef0aa9c3ee38b4d46f988bdec21e42bd2919803ff63c227dd1e4f29a5126b6ed30f06cf7b09b5ffd438e407d84e146c97e9e1b1beeaa291ed7a5b27b57e32053f3fe2bd1ef9081a4b5",
    "svwebid": "verify_",
    "webid": "7724334364243478043",
    "created": 1798461755
  }
];

export const DEVICE = {
  "ua": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/150.0.0.0 Safari/537.36",
  "screen": [
    1920,
    1080,
    1920,
    1040
  ],
  "window": [
    1920,
    1040,
    1920,
    953
  ],
  "hardware_concurrency": 16,
  "device_memory": 16,
  "platform": "Win32",
  "browser": "Chrome",
  "browser_version": "150.0.0.0"
};


// 热榜「话题 → 代表作品」要用的一对反爬凭证；只用来看公开热点页，不含账号。
// 过期后热点页会退回空壳，站点自动降级为跳原站；用 scripts/mint-seeds.mjs 重新铸。
export const HOT_AC = {
  "nonce": "06b32593800bb6b8811a",
  "signature": "_02B4Z6wo00f01TFLoCwAAIDCbJfocsBQRwkxe4SAACdjc6",
  "created": 1798461755
};
