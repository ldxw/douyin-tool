import { DEVICE } from '../seeds.js';

/** Public query params in the exact order used by Douyin's web client. */
export function webParams(device = DEVICE) {
  const [sw, sh] = device.screen;
  const major = String(device.browser_version || '150.0.0.0').split('.')[0];
  return [
    ['device_platform', 'webapp'],
    ['aid', '6383'],
    ['channel', 'channel_pc_web'],
    ['update_version_code', '170400'],
    ['pc_client_type', '1'],
    ['pc_libra_divert', 'Windows'],
    ['support_h265', '1'],
    ['support_dash', '1'],
    ['cpu_core_num', String(device.hardware_concurrency ?? 16)],
    ['version_code', '170400'],
    ['version_name', '17.4.0'],
    ['cookie_enabled', 'true'],
    ['screen_width', String(sw)],
    ['screen_height', String(sh)],
    ['browser_language', 'zh-CN'],
    ['browser_platform', 'Win32'],
    ['browser_name', 'Chrome'],
    ['browser_version', `${major}.0.0.0`],
    ['browser_online', 'true'],
    ['engine_name', 'Blink'],
    ['engine_version', `${major}.0.0.0`],
    ['os_name', 'Windows'],
    ['os_version', '10'],
    ['device_memory', String(device.device_memory ?? 16)],
    ['platform', 'PC'],
    ['downlink', '10'],
    ['effective_type', '4g'],
    ['round_trip_time', '0'],
  ];
}

export { DEVICE };
