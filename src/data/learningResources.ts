import { LearningResourceItem } from '../types/exam';

const CREATED_ISO = '2026-01-01T00:00:00.000Z';

export const DEFAULT_LEARNING_RESOURCES: LearningResourceItem[] = [
  {
    id: 'res-math-formulas',
    title: 'รวมสูตรคณิตศาสตร์ ป.6 สอบเข้า ม.1 ที่ออกบ่อย',
    subject: 'math',
    category: 'formula',
    summary: 'สรุปสูตรพื้นที่ ปริมาตร ร้อยละ อัตราส่วน ห.ร.ม./ค.ร.น. และค่าเฉลี่ยเลขคณิตสำหรับทบทวนก่อนสอบ',
    formulaList: [
      'พื้นที่สามเหลี่ยม = 1/2 × ฐาน × สูง',
      'พื้นที่สี่เหลี่ยมคางหมู = 1/2 × ผลบวกด้านคู่ขนาน × สูง',
      'พื้นที่วงกลม = πr², เส้นรอบวง = 2πr',
      'ปริมาตรทรงสี่เหลี่ยมมุมฉาก = กว้าง × ยาว × สูง (1,000 ลบ.ซม. = 1 ลิตร)',
      'ค่าเฉลี่ยเลขคณิต = ผลรวมของข้อมูลทั้งหมด ÷ จำนวนข้อมูล',
      'อัตราเร็ว = ระยะทาง ÷ เวลา (v = s / t)',
      'ผลคูณของ 2 จำนวน = ห.ร.ม. × ค.ร.น.',
    ],
    sourceLabel: 'สรุปหลักสูตรแกนกลาง ป.6',
    createdAt: CREATED_ISO,
  },
  {
    id: 'res-math-bar-model',
    title: 'เทคนิค Bar Model แก้โจทย์เศษส่วนและร้อยละ',
    subject: 'math',
    category: 'illustrated_guide',
    summary: 'การวาดแท่งเปรียบเทียบส่วนแบ่งช่วยให้เห็นภาพความสัมพันธ์ของเศษส่วน ร้อยละ และอัตราส่วนได้เร็วขึ้น',
    content:
      'เริ่มจากกำหนดจำนวนช่องทั้งหมดให้ลงตัวกับตัวส่วน จากนั้นแรเงาส่วนที่ใช้ไปและเทียบส่วนที่เหลือกับจำนวนจริงที่โจทย์กำหนด วิธีนี้ลดความผิดพลาดในการตั้งสมการและใช้เวลาทำข้อสอบน้อยลง',
    illustration_type: 'bar_model',
    illustration_data: {
      title: 'ตัวอย่าง Bar Model: แบ่ง 5 ส่วนเท่ากัน',
      bars: [
        { label: 'ทั้งหมด (5/5)', totalSegments: 5, filledSegments: 5, color: '#0284C7', valueText: '100%' },
        { label: 'ใช้ไป (3/5)', totalSegments: 5, filledSegments: 3, color: '#059669', valueText: '60%' },
      ],
    },
    sourceLabel: 'คู่มือภาพประกอบคณิตศาสตร์',
    createdAt: CREATED_ISO,
  },
  {
    id: 'res-sci-circuits',
    title: 'สรุปวงจรไฟฟ้าเบื้องต้น: อนุกรม vs ขนาน',
    subject: 'science',
    category: 'illustrated_guide',
    summary: 'เปรียบเทียบการต่อหลอดไฟและเซลล์ไฟฟ้าแบบอนุกรมและแบบขนาน พร้อมผลเมื่อหลอดใดหลอดหนึ่งดับ',
    content:
      'การต่อหลอดไฟแบบอนุกรมมีทางเดินกระแสไฟฟ้าเพียงทางเดียว หากหลอดหนึ่งขาดหลอดอื่นจะดับทั้งหมด ส่วนการต่อแบบขนานมีทางเดินกระแสหลายทาง หากหลอดหนึ่งขาดหลอดที่เหลือยังสว่างตามปกติและมีความสว่างมากกว่า',
    illustration_type: 'circuit',
    illustration_data: {
      circuitType: 'parallel',
      batteries: 1,
      bulbs: 2,
      switchClosed: true,
      label: 'วงจรไฟฟ้าแบบขนาน',
    },
    sourceLabel: 'สรุปวิทยาศาสตร์ ป.6',
    createdAt: CREATED_ISO,
  },
  {
    id: 'res-eng-tenses',
    title: 'สรุปโครงสร้าง Tenses พื้นฐานที่ออกสอบเข้า ม.1',
    subject: 'english',
    category: 'summary',
    summary: 'เปรียบเทียบ Present Simple, Present Continuous, Past Simple และ Future Simple พร้อมคำบอกเวลา',
    formulaList: [
      'Present Simple: S + V1 (s/es) — คำบอกเวลา: always, usually, every day',
      'Present Continuous: S + is/am/are + V-ing — คำบอกเวลา: now, at the moment, Look!',
      'Past Simple: S + V2 — คำบอกเวลา: yesterday, last week, ago',
      'Future Simple: S + will + V.inf — คำบอกเวลา: tomorrow, next year, soon',
    ],
    sourceLabel: 'สรุปไวยากรณ์อังกฤษ ม.1',
    createdAt: CREATED_ISO,
  },
  {
    id: 'res-thai-grammar',
    title: 'หลักภาษาไทย ป.6: ชนิดของคำ คำเป็น-คำตาย และคำราชาศัพท์',
    subject: 'thai',
    category: 'summary',
    summary: 'หลักการจำคำเป็นคำตาย การผันวรรณยุกต์อักษร 3 หมู่ และหลักการใช้คำราชาศัพท์พื้นฐาน',
    content:
      'คำเป็น: สระเสียงยาวในแม่ ก กา หรือสะกดด้วยแม่ กง กน กม เกย เกอว (นมยวง) และสระ อำ ใอ ไอ เอา · คำตาย: สระเสียงสั้นในแม่ ก กา หรือสะกดด้วยแม่ กก กด กบ (กบด)',
    sourceLabel: 'สรุปภาษาไทย ป.6',
    createdAt: CREATED_ISO,
  },
  {
    id: 'res-social-civic',
    title: 'สรุปสังคมศึกษา: ภูมิศาสตร์ไทย เศรษฐศาสตร์ และหน้าที่พลเมือง',
    subject: 'social',
    category: 'summary',
    summary: 'ทบทวนลักษณะภูมิประเทศ 6 ภูมิภาคของไทย กฎอุปสงค์-อุปทาน และโครงสร้างอำนาจอธิปไตย 3 ฝ่าย',
    content:
      'อำนาจอธิปไตยแบ่งเป็น 3 ฝ่าย ได้แก่ ฝ่ายนิติบัญญัติ (รัฐสภา ออกกฎหมาย), ฝ่ายบริหาร (คณะรัฐมนตรี บริหารประเทศ) และฝ่ายตุลาการ (ศาล พิจารณาพิพากษาคดี)',
    sourceLabel: 'สรุปสังคมศึกษา ป.6',
    createdAt: CREATED_ISO,
  },
  {
    id: 'res-aptitude-logic',
    title: 'แนวคิดการทำข้อสอบความถนัดและเหตุผล (Aptitude)',
    subject: 'aptitude',
    category: 'summary',
    summary: 'วิธีวิเคราะห์อนุกรมตัวเลข รูปทรงพับลูกบาศก์ ความสัมพันธ์แบบอุปมาอุปไมย และตรรกะเงื่อนไข',
    content:
      'สำหรับอนุกรมตัวเลขให้ตรวจผลต่างชั้นที่ 1 และชั้นที่ 2 ก่อน จากนั้นจึงดูการคูณ/หารหรืออนุกรมสลับ ส่วนโจทย์ลูกบาศก์ให้จำหลักว่าด้านที่อยู่ตรงข้ามกันในรูปคลี่จะเว้นคั่น 1 ช่องเสมอ',
    sourceLabel: 'คู่มือความถนัด ม.1',
    createdAt: CREATED_ISO,
  },
  {
    id: 'res-obec-portal',
    title: 'เว็บไซต์สำนักงานคณะกรรมการการศึกษาขั้นพื้นฐาน (สพฐ.)',
    subject: 'all',
    category: 'verified_link',
    summary: 'แหล่งข้อมูลทางการสำหรับตรวจสอบปฏิทินการรับนักเรียนชั้น ม.1 และประกาศนโยบายประจำปี',
    externalUrl: 'https://www.obec.go.th',
    sourceLabel: 'หน่วยงานทางการ (สพฐ.)',
    createdAt: CREATED_ISO,
  },
  {
    id: 'res-roonpii-m1-papers',
    title: 'คลังข้อสอบเก่าและแนวข้อสอบเข้า ม.1 — Roonpii Tutor',
    subject: 'all',
    category: 'verified_link',
    summary:
      'รวบรวมแนวข้อสอบเข้า ม.1 แยกตามรายวิชา รอบทั่วไป และห้องเรียนพิเศษ Gifted/EP พร้อมชุด Simulation Test และชีทสรุปสำหรับดาวน์โหลดฝึกเพิ่มเติม',
    externalUrl: 'https://www.roonpii.com/papers?cat=%E0%B8%AA%E0%B8%AD%E0%B8%9A%E0%B9%80%E0%B8%82%E0%B9%89%E0%B8%B2%20%E0%B8%A1.1',
    sourceLabel: 'แหล่งเรียนรู้ภายนอกแนะนำ (Roonpii Tutor)',
    createdAt: CREATED_ISO,
  },
];
