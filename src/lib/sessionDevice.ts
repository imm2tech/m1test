export interface SessionDeviceInfo {
  /** ป้ายหลัก เช่น "Windows · Chrome", "iPhone · Safari", "Android · Chrome" */
  label: string;
  /** ชนิดเครื่อง: คอมพิวเตอร์ / โทรศัพท์ / แท็บเล็ต / ไม่ทราบ */
  deviceType: string;
  /** ระบบปฏิบัติการพร้อมรุ่นเท่าที่ user-agent บอก เช่น "Android 14", "iOS 17.2" */
  os: string;
  /** เบราว์เซอร์ เช่น Chrome, Safari, Edge, Samsung Internet, LINE */
  browser: string;
  /** รุ่นอุปกรณ์เท่าที่อ่านได้ เช่น SM-S918B (Android) */
  model: string;
}

const UNKNOWN: SessionDeviceInfo = {
  label: 'ไม่ระบุอุปกรณ์ (รอการเรียก API ครั้งถัดไป)',
  deviceType: 'ไม่ทราบ',
  os: '',
  browser: '',
  model: '',
};

function parseBrowser(ua: string): string {
  // เรียงจากเฉพาะเจาะจงก่อน เพราะ UA ของ Edge/Opera/Samsung มีคำว่า Chrome ปนอยู่
  if (/Line\//i.test(ua)) return 'LINE';
  if (/FBAN|FBAV|FB_IAB/i.test(ua)) return 'Facebook';
  if (/Instagram/i.test(ua)) return 'Instagram';
  if (/EdgA\/|EdgiOS\/|Edg\//i.test(ua)) return 'Edge';
  if (/OPR\/|Opera/i.test(ua)) return 'Opera';
  if (/SamsungBrowser\//i.test(ua)) return 'Samsung Internet';
  if (/Vivaldi\//i.test(ua)) return 'Vivaldi';
  if (/YaBrowser\//i.test(ua)) return 'Yandex';
  if (/CriOS\//i.test(ua)) return 'Chrome';
  if (/FxiOS\/|Firefox\//i.test(ua)) return 'Firefox';
  if (/Chrome\//i.test(ua)) return 'Chrome';
  if (/Safari\//i.test(ua)) return 'Safari';
  return '';
}

export function parseSessionDevice(ua: string | null | undefined): SessionDeviceInfo {
  if (!ua || ua === '-') return UNKNOWN;

  const browser = parseBrowser(ua);
  let deviceType = 'คอมพิวเตอร์';
  let os = '';
  let model = '';

  const iosVersion = ua.match(/OS (\d+)[_.](\d+)(?:[_.](\d+))? like Mac OS X/i);
  const androidVersion = ua.match(/Android (\d+(?:\.\d+)?)/i);

  if (/iPad/i.test(ua)) {
    deviceType = 'แท็บเล็ต';
    os = iosVersion ? `iPadOS ${iosVersion[1]}.${iosVersion[2]}` : 'iPad';
    model = 'iPad';
  } else if (/iPhone/i.test(ua)) {
    deviceType = 'โทรศัพท์';
    os = iosVersion ? `iOS ${iosVersion[1]}.${iosVersion[2]}` : 'iPhone';
    model = 'iPhone';
  } else if (/Android/i.test(ua)) {
    deviceType = /Mobile/i.test(ua) ? 'โทรศัพท์' : 'แท็บเล็ต';
    os = androidVersion ? `Android ${androidVersion[1]}` : 'Android';
    // รุ่นเครื่องอยู่ในวงเล็บหลัง Android x.x; เช่น "Android 14; SM-S918B Build/..."
    const modelMatch = ua.match(/Android [^;)]+;\s*([^;)]+?)(?:\s+Build\/|\))/i);
    if (modelMatch) model = modelMatch[1].trim();
  } else if (/CrOS/i.test(ua)) {
    os = 'ChromeOS';
  } else if (/Windows NT/i.test(ua)) {
    // Windows NT 10.0 ใช้ทั้ง Windows 10 และ 11 แยกจาก UA ไม่ได้ จึงไม่เดารุ่น
    os = 'Windows';
  } else if (/Mac OS X/i.test(ua)) {
    const macVersion = ua.match(/Mac OS X (\d+)[_.](\d+)/i);
    os = macVersion ? `macOS ${macVersion[1]}.${macVersion[2]}` : 'macOS';
  } else if (/Linux/i.test(ua)) {
    os = 'Linux';
  } else {
    deviceType = 'ไม่ทราบ';
    os = 'อุปกรณ์อื่น';
  }

  const osShort = os.replace(/^(iOS|iPadOS|Android|macOS) .+$/, (m) => m.split(' ')[0]);
  const primary = model === 'iPhone' || model === 'iPad'
    ? model
    : model && model !== osShort && !os.startsWith(model)
      ? `${model} · ${osShort}`
      : osShort;
  const label = browser ? `${primary} · ${browser}` : primary;

  return { label, deviceType, os, browser, model };
}
