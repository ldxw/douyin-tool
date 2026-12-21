// Guest cookie jars. Each was minted from a clean browser visit (no login).
// UIFID_TEMP/ttwid are valid for roughly a year; refresh with scripts/mint-seeds.mjs.
// Keep this file private: these are anonymous session credentials, not accounts.
export const SEEDS = [
  {
    "id": "seed0",
    "ttwid": "1%7CDaMdn1AvN0-hsUI7Q7cyWFznVoej-hFWU7qLNPmL1Oc%7C1797852212%7C1c2295d39b7809cbed43ddd83b60a690f08c33e025994094d4df6d7090ff3e65",
    "uifid": "599531c2d0c6d0ef0aa9c3ee38b4d46f988bdec21e42bd2919803ff63c227dd100d5a17e99e578a72a547aeab3c5e14033b7b0f9a39f07ea3378b8305b194eb2591ad3f91db42765448258d9e3a1fb39",
    "svwebid": "verify_",
    "webid": "7721716393905849856",
    "created": 1797852215
  },
  {
    "id": "seed1",
    "ttwid": "1%7CPqNlOuzkSkQSUEpD3BqLRevDjJSbiSLvXWSvp_-xKrc%7C1797852216%7C75d7e1bf5d510b589375622c15fc6b3b10325ea95f03bf6a03f52ae61d3be2fd",
    "uifid": "599531c2d0c6d0ef0aa9c3ee38b4d46f988bdec21e42bd2919803ff63c227dd100d5a17e99e578a72a547aeab3c5e1400b47cf02c2ad4d3cfc42eaa247fb2d22b82b772532dcac09906d005682994a5d",
    "svwebid": "verify_",
    "webid": "7721716425497069082",
    "created": 1797852220
  },
  {
    "id": "seed2",
    "ttwid": "1%7CmnpBcQ_sjdxJz321KbHZH5biZx8dQgrYdzP_07tOMnU%7C1797852221%7Cd7572ccdb880385dc3589f1ba057d169caf413af8b5a0f3fa33997d9c118c180",
    "uifid": "599531c2d0c6d0ef0aa9c3ee38b4d46f988bdec21e42bd2919803ff63c227dd100d5a17e99e578a72a547aeab3c5e140541cbf8ebd4aef41e53132d53690ca43d35a5611aaab982de8a18b7b12538e75",
    "svwebid": "verify_",
    "webid": "7721716431063434767",
    "created": 1797852224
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
  "nonce": "06b290c3d009f979393bb",
  "signature": "_02B4Z6wo00f01ZHkWfAAAIDCzDgRrIZhITmR1H1AAA9R1d",
  "created": 1797852224
};
