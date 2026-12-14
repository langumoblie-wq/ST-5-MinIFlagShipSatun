import React, { useState, useEffect, useMemo, useRef, createContext, useContext } from 'react';
import { toPng } from 'html-to-image';
import { jsPDF } from 'jspdf';

import { 
  Users, ShieldCheck, Activity, BarChart3, Plus, Shield,
  CheckCircle2, XCircle, Clock, ChevronRight, LogOut, FileText,
  PieChart, TrendingUp, AlertCircle, Network, BookOpen,
  HeartPulse, Smile, Sparkles, ClipboardList, LayoutDashboard, UserSquare2, Star,
  ShieldAlert, Lightbulb, UserCheck, HelpCircle, BarChart2, Layers, RefreshCw, Database, Download, Terminal,
  Brain, Gamepad2, Zap, ShieldOff, Footprints, Flame, Bot, Printer, X, Trophy, Target, Pencil, Filter, ChevronDown, ChevronUp, TrendingDown, Minus,
  Search, Calendar, ArrowRight, History, ChevronLeft, ChevronsLeft, ChevronsRight, Eye, EyeOff, Copy, Check
} from 'lucide-react';

import { GAS_URL, gasRequest, getFirestore, doc, setDoc, getDoc, getDocs, onSnapshot, addDoc, updateDoc, deleteDoc, collection } from './lib/gasDb';
import { 
  BarChart, Bar, XAxis, YAxis, CartesianGrid, Tooltip, Legend, ResponsiveContainer, Cell, LabelList,
  Radar, RadarChart, PolarGrid, PolarAngleAxis, PolarRadiusAxis, AreaChart, Area, ReferenceLine, ReferenceArea,
  PieChart as RechartsPieChart, Pie
} from 'recharts';

// --- Privacy / Name Masking Helper & Context (ระบบซ่อนชื่อ-นามสกุล PDPA) ---
const splitGraphemes = (str: string): string[] => {
  if (!str) return [];
  try {
    if (typeof Intl !== 'undefined' && (Intl as any).Segmenter) {
      const segmenter = new (Intl as any).Segmenter('th', { granularity: 'grapheme' });
      return Array.from(segmenter.segment(str), (s: any) => s.segment);
    }
  } catch (e) {
    // Fallback below
  }
  return Array.from(str);
};

const leadingThaiVowels = new Set(['เ', 'แ', 'โ', 'ไ', 'ใ']);
const honorificPrefixes = new Set(['นาย', 'นาง', 'นางสาว', 'ด.ช.', 'ด.ญ.', 'ครู', 'ดร.', 'ผอ.']);

const maskFullName = (fullName: any, shouldMask: boolean = true): string => {
  if (!shouldMask || !fullName) return String(fullName || '');
  const trimmed = String(fullName).trim();
  if (!trimmed) return '';

  const parts = trimmed.split(/\s+/);
  return parts
    .map((part, idx) => {
      if (idx === 0 && honorificPrefixes.has(part) && parts.length > 1) {
        return part;
      }
      const clusters = splitGraphemes(part);
      if (clusters.length <= 1) return `${part}***`;
      const keepCount = leadingThaiVowels.has(clusters[0]) && clusters.length >= 2 ? 2 : 1;
      return `${clusters.slice(0, keepCount).join('')}***`;
    })
    .join(' ');
};

const PrivacyContext = createContext<{
  hideNames: boolean;
  toggleHideNames: () => void;
  maskName: (name: any) => string;
}>({
  hideNames: false,
  toggleHideNames: () => {},
  maskName: (name: any) => String(name || '')
});

function PrivacyToggleButton({ className = '', compact = false }: { className?: string; compact?: boolean }) {
  const { hideNames, toggleHideNames } = useContext(PrivacyContext);
  return (
    <button
      type="button"
      onClick={toggleHideNames}
      title={hideNames ? 'คลิกเพื่อแสดงชื่อ-นามสกุลจริง' : 'คลิกเพื่อซ่อนชื่อ-นามสกุล (โหมดความเป็นส่วนตัว / PDPA)'}
      className={`inline-flex items-center justify-center gap-2 px-3.5 py-2 rounded-xl text-xs font-bold transition-all cursor-pointer select-none border shrink-0 shadow-2xs ${
        hideNames
          ? 'bg-amber-500 hover:bg-amber-600 text-white border-amber-600 shadow-amber-200/70 ring-2 ring-amber-300/40'
          : 'bg-purple-50 hover:bg-purple-100 text-purple-700 border-purple-200'
      } ${className}`}
    >
      {hideNames ? <Eye size={15} /> : <EyeOff size={15} />}
      <span>
        {hideNames
          ? (compact ? 'แสดงชื่อจริง' : 'แสดงชื่อ-นามสกุลจริง')
          : (compact ? 'ซ่อนชื่อ (PDPA)' : 'ซ่อนชื่อ-นามสกุล (PDPA)')}
      </span>
    </button>
  );
}

// --- Firebase Initialization ---

const db = getFirestore();
const appId = '31b45e5f-9483-4bc1-95a4-d5229107671f';

// --- ST-5 Configuration ---
const st5Questions = [
  "มีปัญหาการนอน นอนไม่หลับหรือนอนมากเกินไป",
  "สมาธิน้อยลง",
  "หงุดหงิด/กระวนกระวาย/ว้าวุ่นใจ",
  "รู้สึกเบื่อ เซ็ง",
  "ไม่อยากพบปะผู้คน"
];

const st5Options = [
  { label: "แทบไม่มี (0)", value: 0 },
  { label: "เป็นบางครั้ง (1)", value: 1 },
  { label: "บ่อยครั้ง (2)", value: 2 },
  { label: "เป็นประจำ (3)", value: 3 }
];

const calculateST5 = (score) => {
  if (score <= 4) {
    return { 
      level: 'เครียดน้อย', color: 'bg-teal-50 text-teal-700 border-teal-200', badge: 'bg-teal-500', risk: 'Low',
      guideUser: [
        "รักษาสุขภาพใจให้สดชื่นเช่นนี้ต่อไป นอนหลับพักผ่อนให้เพียงพอ 7-8 ชั่วโมงต่อวัน",
        "หากิจกรรมผ่อนคลายที่ชอบทำเป็นประจำ เช่น ออกกำลังกาย ฟังเพลง ดูหนัง",
        "หมั่นสังเกตอารมณ์และความรู้สึกของตนเองอย่างสม่ำเสมอ"
      ],
      guideAdmin: [
        "ให้คำชื่นชมและส่งเสริมกิจกรรมเชิงบวกเพื่อรักษาเสถียรภาพทางอารมณ์",
        "จัดกิจกรรมพัฒนาทักษะชีวิต (Life Skills) ร่วมกับกลุ่มเพื่อนตามปกติ",
        "เฝ้าระวังทั่วไปตามระบบดูแลช่วยเหลือนักเรียน"
      ]
    };
  }
  if (score <= 7) {
    return { 
      level: 'เครียดปานกลาง', color: 'bg-amber-50 text-amber-700 border-amber-200', badge: 'bg-amber-400', risk: 'Medium',
      guideUser: [
        "ฝึกเทคนิคการผ่อนคลายความเครียด เช่น การฝึกหายใจลึกๆ (4-4-8) หรือการทำสมาธิเบื้องต้น",
        "พูดคุยระบายความรู้สึกกับเพื่อนสนิท ครอบครัว หรือคุณครูที่ไว้วางใจ ไม่เก็บไว้คนเดียว",
        "จำกัดเวลาการใช้สื่อโซเชียลมีเดียที่อาจกระตุ้นความรู้สึกเชิงลบ"
      ],
      guideAdmin: [
        "ให้คำปรึกษาเบื้องต้น (Counseling) ในพื้นที่ส่วนตัวที่เป็นมิตรและปลอดภัย",
        "ใช้หลัก 3L: Look (มองหาความผิดปกติ) Listen (รับฟังอย่างตั้งใจไม่ตัดสิน) Link (เชื่อมโยงผู้ช่วย)",
        "นัดหมายติดตามผลความเครียดซ้ำภายใน 1-2 สัปดาห์"
      ]
    };
  }
  if (score <= 9) {
    return { 
      level: 'เครียดมาก', color: 'bg-rose-50 text-rose-700 border-rose-200', badge: 'bg-rose-400', risk: 'High',
      guideUser: [
        "ควรเข้ารับการคำปรึกษาจากคุณครูแนะแนว หรือบุคลากรสาธารณสุขประจำโครงการโดยด่วน",
        "อนุญาตให้ตัวเองหยุดพักจากแรงกดดันรอบตัวชั่วคราว และหลีกเลี่ยงการตัดสินใจเรื่องสำคัญขณะเครียด",
        "ใช้แอปพลิเคชันช่วยเหลือจิตใจเบื้องต้น หรือปรึกษาแพทย์หากมีอาการทางกาย เช่น ปวดหัวรุนแรง"
      ],
      guideAdmin: [
        "เชิญนักเรียนพูดคุยเป็นการส่วนตัวทันที และประสานงานร่วมกับครูแนะแนว/ครูฝ่ายปกครอง",
        "ประเมินความเสี่ยงเชิงลึกเพิ่มเติมด้วยแบบประเมินภาวะซึมเศร้า (9Q) และการทำร้ายตนเอง (8Y)",
        "แจ้งและปรึกษาผู้ปกครองด้วยท่าทีที่แสดงความห่วงใยร่วมมือ เพื่อหาทางออกร่วมกัน"
      ]
    };
  }
  return { 
    level: 'เครียดมากที่สุด', color: 'bg-red-50 text-red-700 border-red-200', badge: 'bg-red-500', risk: 'Severe',
    guideUser: [
      "ติดต่อโทรสายด่วนสุขภาพจิต 1323 (โทรฟรีตลอด 24 ชั่วโมง) เพื่อรับการประคับประคองใจทันที",
      "บอกผู้ปกครอง หรือบุคคลใกล้ชิดที่สุดให้ทราบ เพื่อคอยช่วยเหลือและอยู่เป็นเพื่อน",
      "แนะนำให้เข้ารับการประเมินและดูแลจากจิตแพทย์หรือแพทย์ผู้เชี่ยวชาญเพื่อความปลอดภัย"
    ],
    guideAdmin: [
      "เข้าสู่กระบวนการเผชิญเหตุวิกฤต (Crisis Intervention) ทันที ห้ามปล่อยให้นักเรียนอยู่คนเดียว",
      "ส่งต่อ (Refer) ไปยังโรงพยาบาลหรือเครือข่ายสาธารณสุขในพื้นที่ตามมาตรการ Mini Flag Ship Satun",
      "แจ้งผู้ปกครองอย่างเป็นทางการและดูแลความปลอดภัยของนักเรียนอย่างใกล้ชิดขั้นสูงสุด"
    ]
  };
};

const behaviors = {
  desirable: [
    { cat: "ด้านการพัฒนาตนเองและสติปัญญา", items: ["การใฝ่เรียนรู้", "การคิดวิเคราะห์", "การแก้ปัญหา"] },
    { cat: "ด้านอารมณ์และจิตใจ", items: ["การควบคุมอารมณ์", "ความเห็นอกเห็นใจผู้อื่น", "ความภาคภูมิใจในตนเอง"] },
    { cat: "ด้านสังคมและจริยธรรม", items: ["ความรับผิดชอบและวินัย", "การเคารพสิทธิผู้อื่น", "จิตสาธารณะ"] },
    { cat: "ด้านสุขภาพและอนามัย", items: ["การดูแลสุขภาพกาย"] }
  ],
  undesirable: [
    { cat: "พฤติกรรมการใช้ความรุนแรง", items: ["การใช้ความรุนแรงและรังแกกัน (Bullying)", "การก่อความเดือดร้อนรำคาญ"] },
    { cat: "พฤติกรรมเสี่ยงและผิดกฎหมาย", items: ["การใช้สารเสพติด", "การพนัน", "พฤติกรรมทางเพศที่ไม่ปลอดภัย"] },
    { cat: "ปัญหาด้านสุขภาพจิตและอารมณ์", items: ["ภาวะซึมเครียดและวิตกกังวล", "อารมณ์ฉุนเฉียวและก้าวร้าว"] },
    { cat: "พฤติกรรมการหลบเลี่ยงหน้าที่", items: ["การหนีเรียน", "พฤติกรรมถดถอยในการเรียน"] },
    { cat: "การติดสื่อและเทคโนโลยี", items: ["การหมกมุ่นกับสื่อออนไลน์"] }
  ]
};

const schoolOptions = [
  "โรงเรียนควนโดนวิทยา", "โรงเรียนอนุบาลท่าแพพัฒนา", "โรงเรียนทุ่งหว้าวรวิทย์",
  "โรงเรียนพัฒนาการมูลนิธิ", "โรงเรียนบ้านดาหลำ", "โรงเรียนละงูพิทยาคม",
  "โรงเรียนท่าแพผดุงวิทย์", "โรงเรียนบ้านวังปริง"
];
const communityOptions = [
  "ชุมชนเพื่อน้องสุขใจ (เกตรี)", "ชุมชนเพื่อน้องสุขใจ (แป-ระ)"
];

// Area Metadata Mapping: Model, District, and Area
export interface AreaInfo {
  model: string;
  district: string;
}

const areaMetadataMap: Record<string, AreaInfo> = {
  "โรงเรียนควนโดนวิทยา": { model: "โรงเรียน", district: "ควนโดน" },
  "โรงเรียนอนุบาลท่าแพพัฒนา": { model: "โรงเรียน", district: "ท่าแพ" },
  "โรงเรียนทุ่งหว้าวรวิทย์": { model: "โรงเรียน", district: "ทุ่งหว้า" },
  "โรงเรียนพัฒนาการมูลนิธิ": { model: "โรงเรียน", district: "ควนกาหลง" },
  "โรงเรียนบ้านดาหลำ": { model: "โรงเรียน", district: "ละงู" },
  "โรงเรียนละงูพิทยาคม": { model: "โรงเรียน", district: "ละงู" },
  "โรงเรียนท่าแพผดุงวิทย์": { model: "โรงเรียน", district: "ท่าแพ" },
  "โรงเรียนบ้านวังปริง": { model: "โรงเรียน", district: "ท่าแพ" },
  "ชุมชนเพื่อน้องสุขใจ (เกตรี)": { model: "ชุมชน", district: "เมืองสตูล" },
  "ชุมชนเพื่อน้องสุขใจ (แป-ระ)": { model: "ชุมชน", district: "ท่าแพ" }
};

const getAreaMetadata = (aff: string): AreaInfo => {
  if (!aff) return { model: "ไม่ระบุ", district: "ไม่ระบุ" };
  if (areaMetadataMap[aff]) return areaMetadataMap[aff];
  if (aff.includes("ชุมชน")) return { model: "ชุมชน", district: "ไม่ระบุ" };
  if (aff.includes("โรงเรียน") || aff.includes("รร.")) return { model: "โรงเรียน", district: "ไม่ระบุ" };
  return { model: "อื่นๆ", district: "ไม่ระบุ" };
};

const modelOptions = ["โรงเรียน", "ชุมชน"];
const districtOptions = ["ควนโดน", "ท่าแพ", "ทุ่งหว้า", "ควนกาหลง", "ละงู", "เมืองสตูล"];

const getAffiliationOptions = (accountType) => {
  if (['student', 'teacher', 'admin'].includes(accountType)) return [...schoolOptions, ...communityOptions];
  if (accountType === 'community') return communityOptions;
  if (accountType === 'superadmin') return [...schoolOptions, ...communityOptions];
  return [];
};

const getRoleFromAccountType = (type) => {
  if (['student', 'community', 'teacher'].includes(type)) return 'user';
  if (type === 'admin') return 'admin';
  if (type === 'superadmin') return 'superadmin';
  return 'user';
};

const displayAffiliation = (aff) => {
  if (!aff) return '';
  if (Array.isArray(aff)) return aff.join(', ');
  return aff;
};

// สกัดรายการพฤติกรรมเชิงบวก (desirable) และเชิงลบ (undesirable) อย่างปลอดภัย รองรับทั้ง Object Array และ String จาก Google Sheets
const extractBehaviorSelections = (beh: any): { desirable: string[]; undesirable: string[] } => {
  let des: string[] = [];
  let und: string[] = [];

  if (Array.isArray(beh?.selections?.desirable)) {
    des = beh.selections.desirable.filter(Boolean);
  } else if (typeof beh?.desirable === 'string' && beh.desirable.trim()) {
    des = beh.desirable.split(',').map((s: string) => s.trim()).filter(Boolean);
  }

  if (Array.isArray(beh?.selections?.undesirable)) {
    und = beh.selections.undesirable.filter(Boolean);
  } else if (typeof beh?.undesirable === 'string' && beh.undesirable.trim()) {
    und = beh.undesirable.split(',').map((s: string) => s.trim()).filter(Boolean);
  }

  return { desirable: des, undesirable: und };
};

// ตรวจสอบว่ารายการประเมินพฤติกรรมเป็นของนักเรียนคนนี้หรือไม่ รองรับทั้ง targetUid, uid, userId และชื่อ-นามสกุล
const isBehaviorForStudent = (beh: any, student: any): boolean => {
  if (!beh || !student) return false;
  const studentId = String(student.id || '').trim();
  if (studentId) {
    if (beh.targetUid && String(beh.targetUid).trim() === studentId) return true;
    if (beh.uid && String(beh.uid).trim() === studentId) return true;
    if (beh.userId && String(beh.userId).trim() === studentId) return true;
  }
  const studentRawName = String(student.rawName || student.name || '').trim();
  const behRawName = String(beh.rawTargetName || beh.targetName || '').trim();
  if (studentRawName && behRawName && studentRawName === behRawName) return true;
  return false;
};

// Google Sheets Integration

const GOOGLE_WEBAPP_URL = GAS_URL;

const syncToGoogleSheet = async (type, payload) => {
  if (!GOOGLE_WEBAPP_URL) return;
  try {
    // Format timestamp before sending to Google Sheets
    const formattedPayload = { ...payload };
    
    const formatDate = (ts) => {
      if (!ts) return '';
      const d = new Date(ts);
      // Format as DD/MM/YYYY HH:mm:ss
      return d.toLocaleString('th-TH', { 
         day: '2-digit', month: '2-digit', year: 'numeric',
         hour: '2-digit', minute: '2-digit', second: '2-digit'
      });
    };

    // Let Apps Script handle the date formatting natively

    await fetch(GOOGLE_WEBAPP_URL, {
      method: 'POST',
      mode: 'no-cors', 
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ type, data: formattedPayload })
    });
  } catch (error) {
    console.error("Sheet Sync Error:", error);
  }
};

const calculatePearsonCorrelation = (x, y) => {
  let n = x.length;
  if (n <= 1 || y.length === 0 || n !== y.length) return 0; // แก้ไขเพื่อป้องกัน NaN กรณีเลือกดูคนเดียว
  let sumX = 0, sumY = 0, sumXY = 0, sumX2 = 0, sumY2 = 0;
  for (let i = 0; i < n; i++) {
    sumX += x[i]; sumY += y[i]; sumXY += x[i] * y[i];
    sumX2 += x[i] * x[i]; sumY2 += y[i] * y[i];
  }
  let numerator = (n * sumXY) - (sumX * sumY);
  let denominator = Math.sqrt(Math.max(0, n * sumX2 - sumX * sumX) * Math.max(0, n * sumY2 - sumY * sumY));
  if (denominator === 0 || isNaN(denominator)) return 0;
  return numerator / denominator;
};

const parseSheetDate = (dateStr) => {
  if(!dateStr) return Date.now();
  try {
      if (typeof dateStr === 'number') return dateStr;
      const StringDate = String(dateStr);
      const parts = StringDate.split(' ');
      if (parts.length >= 2 && StringDate.includes('/')) {
         const [d, t] = parts;
         const [day, mo, yr] = (d || '').split('/');
         const [h, m, s] = (t || '').split(':');
         const pd = new Date(Number(yr), Number(mo)-1, Number(day), Number(h) || 0, Number(m) || 0, Number(s) || 0).getTime();
         if (!isNaN(pd)) return pd;
      }
      return new Date(StringDate).getTime() || Date.now();
  } catch(e) {
      return Date.now();
  }
};

// ==========================================
// MAIN APP COMPONENT
// ==========================================
export default function App() {
  const [profile, setProfile] = useState(null);
  
  
  const [loading, setLoading] = useState(true);
  const [usersList, setUsersList] = useState([]);
  const [st5Data, setSt5Data] = useState([]);
  const [behaviorData, setBehaviorData] = useState([]);
  const [activeTab, setActiveTab] = useState('dashboard');
  const [hideNames, setHideNames] = useState(false);

  const toggleHideNames = () => setHideNames(prev => !prev);

  const displayProfile = useMemo(() => {
    if (!profile) return null;
    return {
      ...profile,
      rawName: profile.rawName || profile.name,
      name: hideNames ? maskFullName(profile.rawName || profile.name, true) : (profile.rawName || profile.name)
    };
  }, [profile, hideNames]);

  const displayUsersList = useMemo(() => {
    return (usersList || []).map((u: any) => ({
      ...u,
      rawName: u.rawName || u.name,
      name: hideNames ? maskFullName(u.rawName || u.name, true) : (u.rawName || u.name)
    }));
  }, [usersList, hideNames]);

  const displaySt5Data = useMemo(() => {
    return (st5Data || []).map((s: any) => ({
      ...s,
      rawUserName: s.rawUserName || s.userName,
      userName: hideNames ? maskFullName(s.rawUserName || s.userName, true) : (s.rawUserName || s.userName)
    }));
  }, [st5Data, hideNames]);

  const displayBehaviorData = useMemo(() => {
    return (behaviorData || []).map((b: any) => ({
      ...b,
      rawTargetName: b.rawTargetName || b.targetName,
      targetName: hideNames ? maskFullName(b.rawTargetName || b.targetName, true) : (b.rawTargetName || b.targetName)
    }));
  }, [behaviorData, hideNames]);
  
  // Custom Modals State
  const [alertConfig, setAlertConfig] = useState({ isOpen: false, message: '', type: 'success' });
  const [confirmConfig, setConfirmConfig] = useState({ isOpen: false, message: '', type: 'info', onConfirm: null });

  const triggerAlert = (message, type = 'success') => {
    setAlertConfig({ isOpen: true, message, type });
  };

  const triggerConfirm = (message, onConfirmCallback, type = 'info') => {
    setConfirmConfig({
      isOpen: true,
      message,
      type,
      onConfirm: () => {
        setConfirmConfig({ ...confirmConfig, isOpen: false });
        if (onConfirmCallback) onConfirmCallback();
      }
    });
  };

  const [downloadPdfUser, setDownloadPdfUser] = useState(null);

  const triggerDownloadConsentPdf = async (user) => {
    setDownloadPdfUser(user);
    setTimeout(async () => {
      const element = document.getElementById(`consent-pdf-generic`);
      if (!element) return;
      const originalStyles = {
        position: element.style.position,
        left: element.style.left,
        top: element.style.top,
        width: element.style.width,
      };
      element.style.position = 'absolute';
      element.style.left = '0';
      element.style.top = '0';
      element.style.width = '800px';
      element.style.zIndex = '-9999';
      try {
        triggerAlert('กำลังสร้างไฟล์ PDF กรุณารอสักครู่...', 'info');
        const dataUrl = await toPng(element, { quality: 0.95, pixelRatio: 2, backgroundColor: '#ffffff' });
        const pdf = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
        const imgProps = pdf.getImageProperties(dataUrl);
        const pdfWidth = pdf.internal.pageSize.getWidth();
        const pdfHeight = (imgProps.height * pdfWidth) / imgProps.width;
        pdf.addImage(dataUrl, 'PNG', 0, 0, pdfWidth, pdfHeight);
        pdf.save(`ConsentForm_${user.name}.pdf`);
        triggerAlert('โหลด Consent Form สำเร็จ', 'success');
      } catch (err) {
        console.error(err);
        triggerAlert('เกิดข้อผิดพลาดในการสร้าง PDF', 'error');
      } finally {
        element.style.position = originalStyles.position;
        element.style.left = originalStyles.left;
        element.style.top = originalStyles.top;
        element.style.width = originalStyles.width;
        setDownloadPdfUser(null);
      }
    }, 500);
  };

  useEffect(() => {
    const link = document.createElement('link');
    link.href = 'https://fonts.googleapis.com/css2?family=Kanit:wght@300;400;500;600;700&display=swap';
    link.rel = 'stylesheet';
    link.crossOrigin = 'anonymous';
    document.head.appendChild(link);
    return () => document.head.removeChild(link);
  }, []);

  useEffect(() => {
    let isMounted = true;
    const initApp = async () => {
      try {
        const savedSession = localStorage.getItem(`${appId}_session`);
        if (savedSession) {
          const docRef = doc(db, 'artifacts', appId, 'public', 'data', 'users', savedSession);
          const snap = await getDoc(docRef);
          if (isMounted) {
            if (snap && snap.exists && snap.exists()) {
              setProfile({ id: snap.id, ...snap.data() });
            } else {
              localStorage.removeItem(`${appId}_session`);
            }
          }
        }
      } catch (error: any) {
        console.warn("Init session restore warning:", error);
      } finally {
        if (isMounted) {
          setLoading(false);
        }
      }
    };
    initApp();
    return () => { isMounted = false; };
  }, []);

  useEffect(() => {
    if (!profile) return;
    const baseUsersRef = collection(db, 'artifacts', appId, 'public', 'data', 'users');
    const st5Ref = collection(db, 'artifacts', appId, 'public', 'data', 'st5');
    const behaviorRef = collection(db, 'artifacts', appId, 'public', 'data', 'behaviors');

    const unsubUsers = onSnapshot(baseUsersRef, (snap) => {
      const users = snap.docs.map(d => ({ ...(d.data() || {}), id: d.id }));
      setUsersList(users);
      const updatedProfile = users.find(u => u.id === profile.id);
      if (updatedProfile) setProfile(updatedProfile);
    });
    const unsubSt5 = onSnapshot(st5Ref, (snap) => {
      setSt5Data(snap.docs.map(d => ({ ...(d.data() || {}), id: d.id } as any)).sort((a: any, b: any) => b.timestamp - a.timestamp));
    });
    const unsubBehavior = onSnapshot(behaviorRef, (snap) => {
      setBehaviorData(snap.docs.map(d => ({ ...(d.data() || {}), id: d.id } as any)).sort((a: any, b: any) => b.timestamp - a.timestamp));
    });
    return () => { unsubUsers(); unsubSt5(); unsubBehavior(); };
  }, [profile?.id]);

  const handleLogin = (userProfile) => {
    localStorage.setItem(`${appId}_session`, userProfile.id);
    setProfile(userProfile);
    triggerAlert('เข้าสู่ระบบสำเร็จแล้ว ยินดีต้อนรับค่ะ ✦', 'success');
  };
  const handleLogout = () => {
    localStorage.removeItem(`${appId}_session`);
    setProfile(null);
    triggerAlert('ออกจากระบบเรียบร้อยแล้วค่ะ ไว้พบกันใหม่นะ', 'success');
  };

  if (loading) {
    return <div style={{fontFamily: "'Kanit', sans-serif"}} className="flex h-screen items-center justify-center bg-purple-50 text-purple-500 text-lg font-medium tracking-wide"><Sparkles className="animate-spin mr-2"/> กำลังโหลดความสดใส...</div>;
  }

  if (!profile) {
    return (
      <div style={{fontFamily: "'Kanit', sans-serif"}}>
        <AuthContainer onLogin={handleLogin} triggerAlert={triggerAlert} />
        <CuteAlert isOpen={alertConfig.isOpen} message={alertConfig.message} type={alertConfig.type} onClose={() => setAlertConfig({ ...alertConfig, isOpen: false })} />
      </div>
    );
  }

  return (
    <PrivacyContext.Provider value={{ hideNames, toggleHideNames, maskName: (n: any) => maskFullName(n, hideNames) }}>
    <div style={{fontFamily: "'Kanit', sans-serif"}} className="min-h-screen bg-[#fdfbf7] flex flex-col md:flex-row font-kanit text-slate-700">
      
      {/* Sidebar */}
      <div className="w-full md:w-64 xl:w-72 shrink-0 bg-white md:bg-white/80 backdrop-blur-xl md:h-screen flex flex-col shadow-[4px_0_24px_rgba(236,72,153,0.05)] z-20 border-r border-pink-50/50">
        <div className="p-5 md:p-8 flex items-center justify-between md:justify-start gap-4">
          <div className="flex items-center gap-3">
            <div className="w-12 h-12 bg-gradient-to-br from-pink-300 to-purple-400 rounded-2xl flex items-center justify-center shadow-lg shadow-pink-200 text-white transform -rotate-3">
              <HeartPulse size={26} strokeWidth={2.5}/>
            </div>
            <div>
              <h1 className="text-xl md:text-2xl font-bold text-slate-800 tracking-tight leading-none">Mental Care</h1>
              <span className="text-[11px] md:text-xs font-medium text-purple-400">คัดกรองจิต & ประเมินพฤติกรรม</span>
            </div>
          </div>
          <div className="flex items-center gap-2 md:hidden">
            <button onClick={handleLogout} className="p-2 text-slate-400 hover:text-rose-400 bg-slate-50 rounded-full">
              <LogOut size={20} />
            </button>
          </div>
        </div>
        
        <div className="hidden md:block mx-6 mb-6 p-5 bg-gradient-to-br from-indigo-50 to-purple-50 rounded-3xl border border-white shadow-sm">
          <div className="flex items-center gap-3 mb-3">
            <div className="w-10 h-10 bg-white rounded-full flex items-center justify-center text-purple-500 font-bold shadow-sm">
              <Smile size={20}/>
            </div>
            <div className="overflow-hidden">
              <p className="font-bold text-slate-700 truncate">{displayProfile?.name}</p>
              <p className="text-[11px] text-slate-500 font-mono truncate">@{profile.id}</p>
            </div>
          </div>
          {profile.affiliation && (
            <p className="text-[11px] text-slate-600 bg-white/60 px-2 py-1.5 rounded-lg truncate" title={displayAffiliation(profile.affiliation)}>
              📍 {displayAffiliation(profile.affiliation)}
            </p>
          )}
          <div className="mt-3 flex items-center justify-between gap-2 flex-wrap">
             <span className={`px-3 py-1 text-[10px] font-bold rounded-full border ${
              profile.role === 'superadmin' ? 'bg-purple-100 text-purple-700 border-purple-200' : 
              profile.role === 'admin' ? 'bg-sky-100 text-sky-700 border-sky-200' : 'bg-teal-100 text-teal-700 border-teal-200'
            }`}>
              {profile.accountType === 'student' ? 'นักเรียน' :
               profile.accountType === 'community' ? 'ชุมชน' :
               profile.accountType === 'teacher' ? 'ครู' :
               profile.accountType === 'admin' ? 'ครู/ผู้รับผิดชอบ' :
               profile.accountType === 'superadmin' ? 'พี่เลี้ยงโครงการ' : profile.role}
            </span>
          </div>
        </div>

        <nav className="flex-none md:flex-1 overflow-x-auto md:overflow-y-auto px-4 md:px-6 pb-4 md:pb-0 hide-scrollbar">
          <div className="flex flex-row md:flex-col gap-2 md:gap-3 min-w-max md:min-w-0">
            <button 
              onClick={() => setActiveTab('dashboard')}
              className={`px-5 py-3.5 rounded-2xl flex items-center gap-3 transition-all font-medium text-sm md:text-base ${
                activeTab === 'dashboard' 
                  ? 'bg-purple-500 text-white shadow-md shadow-purple-200' 
                  : 'bg-white text-slate-500 hover:bg-purple-50 hover:text-purple-600 border border-slate-100'
              }`}
            >
              {profile.role === 'user' ? <UserSquare2 size={20} /> : profile.role === 'admin' ? <ClipboardList size={20} /> : <LayoutDashboard size={20} />} 
              <span>
                {profile.role === 'user' ? 'พื้นที่ของฉัน' : profile.role === 'admin' ? 'รายชื่อและประเมิน' : 'ภาพรวมระบบ'}
              </span>
            </button>

            {(profile.role === 'admin' || profile.role === 'superadmin') && profile.status === 'approved' && (
               <>
               <button 
                  onClick={() => setActiveTab('behavior_report')}
                  className={`px-5 py-3.5 rounded-2xl flex items-center gap-3 transition-all font-medium text-sm md:text-base ${
                    activeTab === 'behavior_report' 
                      ? 'bg-emerald-500 text-white shadow-md shadow-emerald-200' 
                      : 'bg-white text-slate-500 hover:bg-emerald-50 hover:text-emerald-600 border border-slate-100'
                  }`}
               >
                 <ClipboardList size={20} /> <span>ประวัติประเมินพฤติกรรม</span>
               </button>
               <button 
                  onClick={() => setActiveTab('project_report')}
                  className={`px-5 py-3.5 rounded-2xl flex items-center gap-3 transition-all font-medium text-sm md:text-base ${
                    activeTab === 'project_report' 
                      ? 'bg-blue-500 text-white shadow-md shadow-blue-200' 
                      : 'bg-white text-slate-500 hover:bg-blue-50 hover:text-blue-500 border border-slate-100'
                  }`}
               >
                 <PieChart size={20} /> <span>สรุปผลและติดตามโครงการ</span>
               </button>
               <button 
                  onClick={() => setActiveTab('analytics')}
                  className={`px-5 py-3.5 rounded-2xl flex items-center gap-3 transition-all font-medium text-sm md:text-base ${
                    activeTab === 'analytics' 
                      ? 'bg-pink-400 text-white shadow-md shadow-pink-200' 
                      : 'bg-white text-slate-500 hover:bg-pink-50 hover:text-pink-500 border border-slate-100'
                  }`}
               >
                 <Sparkles size={20} /> <span>รายงานวิเคราะห์ข้อมูล</span>
               </button>
               </>
            )}
            
            {profile.role === 'superadmin' && profile.status === 'approved' && (
               <>
               <button 
                  onClick={() => setActiveTab('executive_report')}
                  className={`px-5 py-3.5 rounded-2xl flex items-center gap-3 transition-all font-medium text-sm md:text-base ${
                    activeTab === 'executive_report' 
                      ? 'bg-amber-500 text-white shadow-md shadow-amber-200' 
                      : 'bg-white text-slate-500 hover:bg-amber-50 hover:text-amber-600 border border-slate-100'
                  }`}
               >
                 <BarChart3 size={20} /> <span>รายงานสำหรับผู้บริหาร</span>
               </button>
               </>
            )}

            {/* เมนู Sync (เฉพาะ Superadmin และ Username: rung เท่านั้น) */}
            {profile.role === 'superadmin' && profile.id === 'rung' && (
               <button 
                  onClick={() => setActiveTab('sync')}
                  className={`px-5 py-3.5 rounded-2xl flex items-center gap-3 transition-all font-medium text-sm md:text-base ${
                    activeTab === 'sync' 
                      ? 'bg-indigo-500 text-white shadow-md shadow-indigo-200' 
                      : 'bg-white text-slate-500 hover:bg-indigo-50 hover:text-indigo-600 border border-slate-100'
                  }`}
               >
                 <RefreshCw size={20} /> <span>ซิงก์ข้อมูล (Sync)</span>
               </button>
            )}
            
            {profile.role === 'superadmin' && profile.id === 'rung' && (
               <button 
                  onClick={() => setActiveTab('import')}
                  className={`px-5 py-3.5 rounded-2xl flex items-center gap-3 transition-all font-medium text-sm md:text-base ${
                    activeTab === 'import' 
                      ? 'bg-teal-500 text-white shadow-md shadow-teal-200' 
                      : 'bg-white text-slate-500 hover:bg-teal-50 hover:text-teal-600 border border-slate-100'
                  }`}
               >
                 <Database size={20} /> <span>จัดการข้อมูล (Import/Backup)</span>
               </button>
            )}
          </div>
        </nav>
        
        <div className="hidden md:block p-6">
          <button onClick={handleLogout} className="w-full py-3.5 flex items-center justify-center gap-2 text-slate-500 hover:text-rose-500 hover:bg-rose-50 rounded-2xl transition font-medium text-sm">
            <LogOut size={18} /> ออกจากระบบ
          </button>
        </div>
      </div>

      {/* Main Content Area */}
      <div className="flex-1 min-w-0 p-4 md:p-6 lg:p-8 overflow-y-auto bg-slate-50/50">
        {profile.status === 'pending' ? (
          <div className="bg-orange-50 p-10 rounded-[2.5rem] border border-orange-100 text-center shadow-sm max-w-md mx-auto mt-10 md:mt-20">
            <div className="w-20 h-20 bg-orange-100 rounded-full flex items-center justify-center mx-auto mb-6 text-orange-400">
               <Clock size={40} />
            </div>
            <h2 className="text-2xl font-bold text-orange-700 mb-3">รอการอนุมัติสิทธิ์</h2>
            <p className="text-orange-600/80 leading-relaxed text-sm">บัญชีผู้ใช้งานของคุณกำลังรอการอนุมัติจากพี่เลี้ยงโครงการ โปรดรอสักครู่</p>
          </div>
        ) : (
          <div className="max-w-[1440px] mx-auto space-y-5 md:space-y-6 animate-in fade-in slide-in-from-bottom-4 duration-500">
            {/* 🟢 แถบควบคุมการซ่อน/แสดงชื่อ-นามสกุลส่วนกลาง (PDPA Privacy Bar - แสดงทุกหน้า) */}
            <div className="no-print bg-white/95 backdrop-blur-md px-4 py-3 md:px-6 md:py-3.5 rounded-2xl shadow-xs border border-purple-100 flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-2.5">
                <div className={`w-8 h-8 rounded-xl flex items-center justify-center shrink-0 ${hideNames ? 'bg-amber-100 text-amber-600' : 'bg-purple-100 text-purple-600'}`}>
                  {hideNames ? <EyeOff size={17} /> : <ShieldCheck size={17} />}
                </div>
                <div>
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="text-xs md:text-sm font-black text-slate-800">
                      ระบบคุ้มครองข้อมูลส่วนบุคคล (PDPA Privacy Mode)
                    </span>
                    <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold border ${
                      hideNames
                        ? 'bg-amber-50 text-amber-700 border-amber-200'
                        : 'bg-emerald-50 text-emerald-700 border-emerald-200'
                    }`}>
                      {hideNames ? 'สถานะ: กำลังซ่อนชื่อ-นามสกุล (ก*** ท***)' : 'สถานะ: แสดงชื่อ-นามสกุลปกติ'}
                    </span>
                  </div>
                </div>
              </div>
              <PrivacyToggleButton />
            </div>

            {activeTab === 'dashboard' && profile.role === 'user' && <UserDashboard users={displayUsersList} profile={displayProfile} st5Data={displaySt5Data} behaviorData={displayBehaviorData} triggerAlert={triggerAlert} triggerConfirm={triggerConfirm} />}
            {activeTab === 'dashboard' && profile.role === 'admin' && <AdminDashboard users={displayUsersList} st5Data={displaySt5Data} behaviorData={displayBehaviorData} profile={displayProfile} triggerAlert={triggerAlert} triggerConfirm={triggerConfirm} triggerDownloadConsentPdf={triggerDownloadConsentPdf} />}
            {activeTab === 'dashboard' && profile.role === 'superadmin' && <SuperAdminDashboard users={displayUsersList} st5Data={displaySt5Data} behaviorData={displayBehaviorData} profile={displayProfile} triggerAlert={triggerAlert} triggerConfirm={triggerConfirm} triggerDownloadConsentPdf={triggerDownloadConsentPdf} />}
            {activeTab === 'behavior_report' && (profile.role === 'admin' || profile.role === 'superadmin') && (
              <SuperAdminBehaviorReportDashboard users={displayUsersList} st5Data={displaySt5Data} behaviorData={displayBehaviorData} profile={displayProfile} triggerAlert={triggerAlert} triggerConfirm={triggerConfirm} />
            )}
            {activeTab === 'analytics' && (profile.role === 'admin' || profile.role === 'superadmin') && (
              <ExecutiveAnalyticsDashboard users={displayUsersList} st5Data={displaySt5Data} behaviorData={displayBehaviorData} profile={displayProfile} />
            )}
            {activeTab === 'project_report' && (profile.role === 'admin' || profile.role === 'superadmin') && (
              <ProjectReportDashboard users={displayUsersList} st5Data={displaySt5Data} behaviorData={displayBehaviorData} profile={displayProfile} />
            )}
            {activeTab === 'executive_report' && profile.role === 'superadmin' && (
              <ExecutiveSummaryReport users={displayUsersList} st5Data={displaySt5Data} behaviorData={displayBehaviorData} profile={displayProfile} />
            )}
            {activeTab === 'sync' && profile.role === 'superadmin' && profile.id === 'rung' && (
              <SyncDashboard triggerAlert={triggerAlert} triggerConfirm={triggerConfirm} st5Data={st5Data} behaviorData={behaviorData} />
            )}
            {activeTab === 'import' && profile.role === 'superadmin' && profile.id === 'rung' && (
              <ImportDashboard triggerAlert={triggerAlert} triggerConfirm={triggerConfirm} profile={displayProfile} />
            )}
          </div>
        )}
      </div>

      {/* Reusable Cute Modals Overlay */}
      <CuteAlert isOpen={alertConfig.isOpen} message={alertConfig.message} type={alertConfig.type} onClose={() => setAlertConfig({ ...alertConfig, isOpen: false })} />
      <ConfirmModal isOpen={confirmConfig.isOpen} message={confirmConfig.message} type={confirmConfig.type} onConfirm={confirmConfig.onConfirm} onCancel={() => setConfirmConfig({ ...confirmConfig, isOpen: false })} />

      <style dangerouslySetInnerHTML={{__html: `
        .hide-scrollbar::-webkit-scrollbar { display: none; }
        .hide-scrollbar { -ms-overflow-style: none; scrollbar-width: none; }
        .custom-scrollbar::-webkit-scrollbar { width: 6px; }
        .custom-scrollbar::-webkit-scrollbar-track { background: transparent; }
        .custom-scrollbar::-webkit-scrollbar-thumb { background-color: #cbd5e1; border-radius: 20px; }
        
        @media print {
          body { background-color: white !important; }
          .md\\:w-64, .md\\:w-72, .lg\\:w-72 { display: none !important; }
          .no-print, .hide-on-print { display: none !important; }
          .print-only { display: block !important; }
          .flex-1 { padding: 0 !important; background: white !important; }
          
          .print-container { width: 100% !important; margin: 0 !important; padding: 10px !important; }
          .print-card { 
            border: 1px solid #e2e8f0 !important; 
            box-shadow: none !important; 
            break-inside: avoid; 
            margin-bottom: 20px;
            background: white !important;
          }
          * { -webkit-print-color-adjust: exact !important; print-color-adjust: exact !important; }
        }
      `}} />

      {/* Hidden Div for Generating Consent PDF via triggerDownloadConsentPdf */}
      {downloadPdfUser && (
        <div className="fixed top-[-9999px] left-[-9999px] w-[800px] bg-white text-black overflow-hidden pointer-events-none z-[-100]">
           <div id="consent-pdf-generic">
             <ConsentDocument 
                 name={downloadPdfUser.name} 
                 dateStr={downloadPdfUser.createdAt ? new Date(downloadPdfUser.createdAt).toLocaleDateString('th-TH', { year: 'numeric', month: 'long', day: 'numeric' }) : new Date().toLocaleDateString('th-TH', { year: 'numeric', month: 'long', day: 'numeric' })}
                 hidePrintBtn={true}
                 onPrint={() => {}}
             />
           </div>
        </div>
      )}
    </div>
    </PrivacyContext.Provider>
  );
}

// ==========================================
// CUTE MODAL POPUP COMPONENTS
// ==========================================
function CuteAlert({ isOpen, message, type = 'success', onClose }) {
  if (!isOpen) return null;
  return (
    <div className="fixed inset-0 z-[100] flex items-center justify-center p-4 bg-slate-900/40 backdrop-blur-sm animate-in fade-in duration-200">
      <div className="w-full max-w-sm bg-white p-6 md:p-8 rounded-[2.5rem] shadow-2xl border border-slate-100 text-center space-y-5 animate-in zoom-in-95 duration-300">
        <div className="mx-auto w-20 h-20 rounded-full flex items-center justify-center shadow-lg transform scale-105">
          {type === 'success' ? (
            <div className="w-20 h-20 bg-teal-50 rounded-full flex items-center justify-center text-teal-500 border-2 border-teal-100">
              <CheckCircle2 size={40} className="animate-bounce" />
            </div>
          ) : (
            <div className="w-20 h-20 bg-rose-50 rounded-full flex items-center justify-center text-rose-500 border-2 border-rose-100">
              <AlertCircle size={40} className="animate-pulse" />
            </div>
          )}
        </div>
        <div>
          <h4 className="text-xl font-black text-slate-800">{type === 'success' ? 'สำเร็จเรียบร้อย! ✦' : 'แจ้งเตือน'}</h4>
          <p className="text-sm font-medium text-slate-500 leading-relaxed mt-2 whitespace-pre-line">{message}</p>
        </div>
        <button 
          onClick={onClose}
          className="w-full py-4 bg-gradient-to-r from-purple-400 to-pink-400 text-white rounded-3xl font-bold hover:opacity-95 transition shadow-lg shadow-pink-100 text-sm tracking-wide"
        >
          ตกลง
        </button>
      </div>
    </div>
  );
}

function ConfirmModal({ isOpen, message, type = 'info', onConfirm, onCancel }) {
  if (!isOpen) return null;
  const isDanger = type === 'danger';
  return (
    <div className="fixed inset-0 z-[100] flex items-center justify-center p-4 bg-slate-900/40 backdrop-blur-sm animate-in fade-in duration-200">
      <div className="w-full max-w-sm bg-white p-6 md:p-8 rounded-[2.5rem] shadow-2xl border border-slate-100 text-center space-y-5 animate-in zoom-in-95 duration-300">
        <div className={`mx-auto w-20 h-20 rounded-full flex items-center justify-center shadow-lg transform scale-105 ${isDanger ? 'bg-rose-50 text-rose-500 border-2 border-rose-100' : 'bg-indigo-50 text-indigo-500 border-2 border-indigo-100'}`}>
          {isDanger ? <AlertCircle size={40} className="animate-pulse" /> : <HelpCircle size={40} className="animate-pulse" />}
        </div>
        <div>
          <h4 className={`text-xl font-black ${isDanger ? 'text-rose-600' : 'text-slate-800'}`}>ยืนยันการดำเนินการ</h4>
          <p className="text-sm font-medium text-slate-500 leading-relaxed mt-2 whitespace-pre-line">{message}</p>
        </div>
        <div className="flex gap-3">
          <button 
            onClick={onCancel}
            className="flex-1 py-3.5 bg-slate-100 text-slate-500 rounded-3xl font-bold hover:bg-slate-200 transition text-sm"
          >
            ยกเลิก
          </button>
          <button 
            onClick={onConfirm}
            className={`flex-1 py-3.5 text-white rounded-3xl font-bold transition shadow-lg text-sm ${isDanger ? 'bg-rose-500 hover:bg-rose-600 shadow-rose-100' : 'bg-indigo-500 hover:bg-indigo-600 shadow-indigo-100'}`}
          >
            ยืนยัน
          </button>
        </div>
      </div>
    </div>
  );
}

// ==========================================
// CONSENT DOCUMENT FOR PRINTING & VIEWING
// ==========================================
function ConsentDocument({ name, dateStr, hidePrintBtn = false, onPrint }) {
  return (
    <div style={{ fontFamily: "'Kanit', sans-serif" }} className="bg-white p-8 md:p-12 font-kanit text-slate-800 max-w-4xl mx-auto shadow-sm border border-slate-200">
       <h1 className="text-center font-bold text-xl md:text-2xl mb-2">เอกสารแสดงความยินยอม (Consent Form) (สำหรับบุคคลทั่วไป)</h1>
       <h2 className="text-center font-bold text-lg md:text-xl mb-2 bg-slate-100 p-2 rounded-lg">แบบแสดงความยินยอม (Consent Form)</h2>
       <p className="font-bold mb-6 text-center text-purple-700">ภายใต้โครงการ Mini Flag Ship Satun</p>

       <p className="mb-4 indent-8 leading-relaxed">
         ข้าพเจ้าทราบดีว่าผู้รับทุนจำเป็นต้องเก็บรวบรวม ใช้ หรือเปิดเผย (ซึ่งต่อไปในเอกสารนี้เรียกว่า “ประมวลผล”) ข้อมูลส่วนบุคคลของข้าพเจ้า โดยมีรายละเอียดดังนี้
       </p>
       <div className="mb-6 pl-4 md:pl-8">
         <p className="font-bold mb-2">1. วัตถุประสงค์ในการขอความยินยอม</p>
         <p className="leading-relaxed text-sm md:text-base">
           เก็บข้อมูลส่วนบุคคล ได้แก่ ชื่อ สกุล ที่อยู่ ประวัติการประเมินสุขภาพจิต และอื่นๆที่เกี่ยวข้อง สำหรับใช้ในการดำเนินงานโครงการดังกล่าว เพื่อนำมาวิเคราะห์ข้อมูล และออกแบบกิจกรรมให้เหมาะสมกับท่านในปรับเปลี่ยนพฤติกรรมให้มีสุขภาพที่ดีขึ้น
         </p>
       </div>

       <div className="flex flex-col sm:flex-row justify-center gap-4 sm:gap-12 mb-8 font-bold bg-purple-50 p-6 rounded-2xl border border-purple-100">
         <div className="flex items-center gap-3">
           <div className="w-6 h-6 border-2 border-black flex items-center justify-center bg-white rounded-sm">
             <span className="text-xl leading-none font-black text-black">✓</span>
           </div>
           <span>ข้าพเจ้าให้ความยินยอม</span>
         </div>
         <div className="flex items-center gap-3 opacity-50">
           <div className="w-6 h-6 border-2 border-black bg-white rounded-sm"></div>
           <span>ข้าพเจ้าไม่ให้ความยินยอม</span>
         </div>
       </div>

       <p className="mb-4 indent-8 leading-relaxed text-sm md:text-base">
         ทั้งนี้ ก่อนการแสดงเจตนาในครั้งนี้ ข้าพเจ้าได้อ่านรายละเอียดจากเอกสารชี้แจงข้อมูลหรือได้รับคำอธิบายถึงวัตถุประสงค์ในการประมวลผลข้อมูลส่วนบุคคลของข้าพเจ้าโดยละเอียดและมีความเข้าใจเป็นอย่างดีแล้ว และข้าพเจ้าได้ให้ความยินยอมหรือปฏิเสธไม่ให้ความยินยอมในเอกสารฉบับนี้ด้วยความสมัครใจโดยปราศจากการบังคับหรือชักจูง
       </p>
       <p className="mb-4 indent-8 leading-relaxed text-sm md:text-base">
         ข้าพเจ้าทราบว่าสามารถถอนความยินยอมนี้เสียเมื่อใดก็ได้ เว้นแต่ในกรณีที่มีข้อจำกัดสิทธิตามกฎหมาย และข้าพเจ้าทราบว่าการถอนความยินยอมนี้ไม่มีผลกระทบต่อการประมวลผลข้อมูลส่วนบุคคลของข้าพเจ้าที่ได้ดำเนินการเสร็จสิ้นไปแล้วก่อนการถอนความยินยอม
       </p>
       <p className="mb-12 indent-8 leading-relaxed text-sm md:text-base font-bold text-slate-700">
         ข้าพเจ้าได้อ่านเอกสารฉบับนี้โดยละเอียดและมีความเข้าใจเป็นอย่างดีแล้วจึงได้ลงลายมือชื่อไว้เป็นหลักฐาน
       </p>

       <div className="flex flex-col items-center mt-12 sm:w-2/3 ml-auto text-sm md:text-base">
         <div className="flex items-end mb-4 w-full">
            <span className="whitespace-nowrap mr-2">(ลงชื่อ)</span>
            <div className="flex-1 border-b border-black border-dashed text-center font-bold text-lg text-purple-700 font-handwriting pb-1 px-4">{name || '...........................................'}</div>
            <span className="whitespace-nowrap ml-2">ผู้เข้าร่วมกิจกรรม/เจ้าของข้อมูลส่วนบุคคล</span>
         </div>
         <div className="flex items-end mb-4 w-full justify-center">
            <span className="whitespace-nowrap mr-2">(</span>
            <div className="w-64 text-center font-medium">{name || '...........................................'}</div>
            <span className="whitespace-nowrap ml-2">)</span>
         </div>
         <div className="flex items-end w-full justify-center">
            <span className="whitespace-nowrap mr-2">วันที่</span>
            <div className="w-64 border-b border-black border-dashed text-center pb-1">{dateStr || '........./......../.........'}</div>
         </div>
       </div>
       
       {!hidePrintBtn && (
         <div data-html2canvas-ignore="true" className="mt-12 flex justify-center print:hidden border-t border-slate-100 pt-8">
            <button onClick={onPrint} className="bg-purple-600 text-white px-8 py-3 rounded-2xl font-bold flex items-center gap-2 hover:bg-purple-700 transition shadow-lg shadow-purple-200">
               <Printer size={20} /> พิมพ์ / บันทึกเป็น PDF
            </button>
         </div>
       )}
    </div>
  )
}

// ==========================================
// AUTHENTICATION CONTAINERS
// ==========================================
function AuthContainer({ onLogin, triggerAlert }) {
  const [isLogin, setIsLogin] = useState(true);

  return (
    <div className="min-h-screen bg-gradient-to-br from-pink-50 via-purple-50 to-sky-50 flex flex-col items-center justify-center p-4">
      <div className="mb-8 text-center animate-in zoom-in duration-500">
        <div className="w-24 h-24 bg-white rounded-[2rem] flex items-center justify-center mx-auto mb-6 shadow-xl shadow-purple-200/50 transform rotate-3">
          <HeartPulse className="text-purple-400" size={48} strokeWidth={2} />
        </div>
        <h1 className="text-2xl md:text-3xl font-extrabold text-slate-800 tracking-tight leading-tight">
          Mental Care <br className="hidden sm:block" /> ระบบคัดกรองสุขภาพจิตและประเมินพฤติกรรม
        </h1>
        <p className="text-purple-500 mt-3 font-bold text-lg">พื้นที่แห่งความเข้าใจ ใส่ใจสุขภาพจิต</p>
        <p className="text-sky-600 mt-1 font-medium text-sm">ภายใต้โครงการ Mini Flag Ship Satun</p>
        <p className="text-slate-500 mt-2 text-xs">ผู้จัดทำ นายรุ่งศักดิ์ จอสกุล นักวิชาการสาธารณสุขชำนาญการ</p>
      </div>
      
      <div className="bg-white/80 backdrop-blur-xl p-8 md:p-10 rounded-[3rem] shadow-2xl shadow-purple-200/40 w-full max-w-md border border-white">
        <div className="flex bg-slate-100/80 p-1.5 rounded-3xl mb-8">
          <button 
            className={`flex-1 py-3 text-sm font-bold rounded-[1.25rem] transition-all duration-300 ${isLogin ? 'bg-white shadow-sm text-purple-600' : 'text-slate-400 hover:text-slate-600'}`}
            onClick={() => setIsLogin(true)}
          >
            เข้าสู่ระบบ
          </button>
          <button 
            className={`flex-1 py-3 text-sm font-bold rounded-[1.25rem] transition-all duration-300 ${!isLogin ? 'bg-white shadow-sm text-purple-600' : 'text-slate-400 hover:text-slate-600'}`}
            onClick={() => setIsLogin(false)}
          >
            สร้างบัญชีใหม่
          </button>
        </div>

        {isLogin ? <LoginForm onLoginSuccess={onLogin} /> : <RegisterForm onRegisterSuccess={() => { setIsLogin(true); triggerAlert('สร้างบัญชีผู้ใช้ใหม่เรียบร้อยแล้วค่ะ โปรดเข้าสู่ระบบ', 'success'); }} />}
      </div>
    </div>
  );
}

function LoginForm({ onLoginSuccess }) {
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);

  const handleLogin = async (e) => {
    e.preventDefault();
    setError('');
    if (!username || !password) return setError('กรุณากรอกข้อมูลให้ครบถ้วน');
    setLoading(true);
    try {
      const docRef = doc(db, 'artifacts', appId, 'public', 'data', 'users', username.toLowerCase());
      const snap = await getDoc(docRef);
      const data = snap.exists() ? snap.data() : null;
      if (data && String(data.password) === String(password)) {
        onLoginSuccess({ id: snap.id, ...snap.data() });
      } else {
        setError('ชื่อผู้ใช้งานหรือรหัสผ่านไม่ถูกต้อง');
      }
    } catch (err) {
      console.error("Login Error:", err);
      setError(err.message || 'เกิดข้อผิดพลาดในการเชื่อมต่อ');
    }
    setLoading(false);
  };

  return (
    <form onSubmit={handleLogin} className="space-y-5">
      {error && <div className="p-4 bg-rose-50 text-rose-500 text-sm rounded-2xl border border-rose-100 flex items-center gap-2 font-medium"><AlertCircle size={18}/> {error}</div>}
      <div>
        <label className="block text-sm font-bold text-slate-600 mb-2 pl-2">ชื่อผู้ใช้งาน</label>
        <input 
          type="text" 
          className="w-full p-4 border border-slate-200 rounded-3xl focus:ring-4 focus:ring-purple-500/20 focus:border-purple-400 outline-none bg-white transition-all text-sm"
          value={username} onChange={e => setUsername(e.target.value)} placeholder="Username"
        />
      </div>
      <div>
        <label className="block text-sm font-bold text-slate-600 mb-2 pl-2">รหัสผ่าน</label>
        <input 
          type="password" 
          className="w-full p-4 border border-slate-200 rounded-3xl focus:ring-4 focus:ring-purple-500/20 focus:border-purple-400 outline-none bg-white transition-all text-sm"
          value={password} onChange={e => setPassword(e.target.value)} placeholder="Password"
        />
      </div>
      <button 
        type="submit" disabled={loading}
        className="w-full bg-gradient-to-r from-purple-400 to-pink-400 text-white p-4 rounded-3xl font-bold hover:opacity-90 disabled:opacity-50 transition-all shadow-lg shadow-pink-200 mt-6 text-base"
      >
        {loading ? 'กำลังโหลด...' : 'เริ่มต้นใช้งาน ✦'}
      </button>
    </form>
  );
}

function RegisterForm({ onRegisterSuccess }) {
  const [formData, setFormData] = useState({ 
    username: '', password: '', name: '', accountType: 'student', affiliation: schoolOptions[0] 
  });
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');
  const [loading, setLoading] = useState(false);
  const [showConsent, setShowConsent] = useState(false);
  const [isConsented, setIsConsented] = useState(false);
  const [registeredUser, setRegisteredUser] = useState(null);

  const handleRegister = async (e) => {
    e.preventDefault();
    setError('');
    if (!formData.username || !formData.password || !formData.name) return setError('กรุณากรอกข้อมูลให้ครบถ้วน');
    if (!isConsented) return setError('กรุณาอ่านและกดยอมรับเอกสารความยินยอม (Consent Form) ก่อนสร้างบัญชี');
    
    setLoading(true);
    try {
      const usernameKey = formData.username.toLowerCase();
      const docRef = doc(db, 'artifacts', appId, 'public', 'data', 'users', usernameKey);
      const snap = await getDoc(docRef);
      
      if (snap.exists()) {
        setError('ชื่อนี้มีคนใช้แล้วจ้า ลองชื่ออื่นดูนะ');
      } else {
        const role = getRoleFromAccountType(formData.accountType);
        const userData = { ...formData, role, status: role === 'admin' ? 'pending' : 'approved', createdAt: Date.now() };
        await setDoc(docRef, userData);
        syncToGoogleSheet('REGISTER', { username: usernameKey, ...userData });
        setSuccess('สร้างบัญชีสำเร็จ! กรุณาพิมพ์หรือบันทึกเอกสารความยินยอมก่อนเข้าสู่ระบบ');
        setRegisteredUser(userData);
      }
    } catch (err) {
      setError(err.message || 'เกิดข้อผิดพลาดในการเชื่อมต่อ');
    }
    setLoading(false);
  };

  const generatePdfFromElement = async (elementId, filename) => {
    const element = document.getElementById(elementId);
    if (!element) return;
    
    // Temporarily make it visible if it's hidden
    const originalStyles = {
      position: element.style.position,
      left: element.style.left,
      top: element.style.top,
      width: element.style.width,
    };
    
    // ensure it's in viewport and rendered
    element.style.position = 'absolute';
    element.style.left = '0';
    element.style.top = '0';
    element.style.width = '800px';
    element.style.zIndex = '-9999';

    try {
      setLoading(true); // Assuming setLoading is accessible in this scope (it is in RegisterForm)
      const dataUrl = await toPng(element, { quality: 0.95, pixelRatio: 2, backgroundColor: '#ffffff' });
      const pdf = new jsPDF({
        orientation: 'portrait',
        unit: 'mm',
        format: 'a4'
      });
      
      const imgProps = pdf.getImageProperties(dataUrl);
      const pdfWidth = pdf.internal.pageSize.getWidth();
      const pdfHeight = (imgProps.height * pdfWidth) / imgProps.width;
      
      pdf.addImage(dataUrl, 'PNG', 0, 0, pdfWidth, pdfHeight);
      pdf.save(filename); // Still download it locally for the user
      
      // Get base64 string
      const pdfBase64 = pdf.output('datauristring').split(',')[1];
      
      // Upload to Google Drive via Apps Script
      await gasRequest('UPLOAD_PDF', 'Users', { filename: filename, base64: pdfBase64 });
      
      setSuccess('สร้างบัญชีและบันทึก PDF ลง Google Drive สำเร็จ!');
    } catch (err) {
      console.error('Error generating/uploading PDF', err);
      setError('เกิดข้อผิดพลาดในการสร้างหรืออัปโหลด PDF');
    } finally {
      element.style.position = originalStyles.position;
      element.style.left = originalStyles.left;
      element.style.top = originalStyles.top;
      element.style.width = originalStyles.width;
      setLoading(false);
    }
  };

  const handlePrintConsent = () => {
    generatePdfFromElement('consent-success-pdf', `${registeredUser?.name || 'ConsentForm'}.pdf`);
  };

  const handlePrintModal = () => {
    generatePdfFromElement('consent-modal-pdf', `${formData.name || 'ConsentForm'}.pdf`);
  };

  const inputClass = "w-full p-4 border border-slate-200 rounded-2xl focus:ring-4 focus:ring-purple-500/20 focus:border-purple-400 outline-none bg-white transition-all text-sm";
  const labelClass = "block text-xs font-bold text-slate-500 mb-1.5 pl-1";

  if (registeredUser) {
     return (
       <div className="space-y-6 text-center animate-in zoom-in">
         <div className="w-16 h-16 bg-teal-100 rounded-full flex items-center justify-center mx-auto text-teal-600 mb-4">
            <CheckCircle2 size={32} />
         </div>
         <h3 className="text-xl font-bold text-slate-800">สร้างบัญชีสำเร็จ!</h3>
         <p className="text-sm text-slate-500 mb-6 leading-relaxed">
           ระบบได้บันทึกข้อมูลของคุณเรียบร้อยแล้ว<br/>
           กรุณากดปุ่มด้านล่างเพื่อพิมพ์ หรือบันทึกเอกสารแสดงความยินยอม (Consent Form) เป็น PDF
         </p>
         
         <div className="absolute top-[-9999px] left-[-9999px] w-[800px] bg-white text-black">
            <div id="consent-success-pdf">
              <ConsentDocument 
                  name={registeredUser.name} 
                  dateStr={new Date().toLocaleDateString('th-TH', { year: 'numeric', month: 'long', day: 'numeric' })}
                  hidePrintBtn={true}
                  onPrint={() => {}}
              />
            </div>
         </div>

         <div className="flex flex-col gap-3">
            <button onClick={handlePrintConsent} className="w-full bg-purple-600 text-white p-4 rounded-3xl font-bold hover:bg-purple-700 transition shadow-md flex items-center justify-center gap-2">
               <Printer size={20} /> พิมพ์ / บันทึก Consent Form
            </button>
            <button onClick={onRegisterSuccess} className="w-full bg-slate-100 text-slate-600 p-4 rounded-3xl font-bold hover:bg-slate-200 transition">
               กลับไปหน้าเข้าสู่ระบบ
            </button>
         </div>
       </div>
     )
  }

  return (
    <>
      <form onSubmit={handleRegister} className="space-y-4">
        {error && <div className="p-3 bg-rose-50 text-rose-500 text-sm rounded-xl border border-rose-100 flex items-center gap-2"><XCircle size={16}/> {error}</div>}
        {success && <div className="p-3 bg-teal-50 text-teal-600 text-sm rounded-xl border border-teal-100 flex items-center gap-2"><CheckCircle2 size={16}/> {success}</div>}
        
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <div className="md:col-span-2">
            <label className={labelClass}>ชื่อ-นามสกุล</label>
            <input type="text" className={inputClass} value={formData.name} onChange={e => setFormData({...formData, name: e.target.value})} placeholder="ชื่อและนามสกุล" />
          </div>
          <div>
            <label className={labelClass}>Username</label>
            <input type="text" className={inputClass} value={formData.username} onChange={e => setFormData({...formData, username: e.target.value.replace(/\s+/g, '')})} placeholder="ภาษาอังกฤษ/ตัวเลข" />
          </div>
          <div>
            <label className={labelClass}>รหัสผ่าน</label>
            <input type="password" className={inputClass} value={formData.password} onChange={e => setFormData({...formData, password: e.target.value})} placeholder="ตั้งรหัสผ่าน" />
          </div>
          <div className="md:col-span-2">
            <label className={labelClass}>คุณคือใคร?</label>
            <select className={inputClass} value={formData.accountType} onChange={e => {
                const newType = e.target.value;
                setFormData({...formData, accountType: newType, affiliation: newType === 'superadmin' ? [] : (getAffiliationOptions(newType)[0] || '')});
              }}>
              <option value="student">นักเรียน</option>
              <option value="community">คนในชุมชน</option>
              <option value="teacher">คุณครู</option>
              <option value="admin">ครู/ผู้รับผิดชอบ (Admin)</option>
              <option value="superadmin">พี่เลี้ยงโครงการ (Superadmin)</option>
            </select>
          </div>
          
          <div className="md:col-span-2">
            <label className={labelClass}>สังกัดอยู่ที่ไหน?</label>
            {formData.accountType === 'superadmin' ? (
              <div className="w-full p-4 border border-slate-200 rounded-2xl bg-white h-32 overflow-y-auto">
                {getAffiliationOptions(formData.accountType).map((opt, idx) => (
                  <label key={idx} className="flex items-start space-x-3 mb-2.5 cursor-pointer group">
                    <input type="checkbox" checked={Array.isArray(formData.affiliation) && formData.affiliation.includes(opt)}
                      onChange={(e) => {
                        const current = Array.isArray(formData.affiliation) ? formData.affiliation : [];
                        setFormData({...formData, affiliation: e.target.checked ? [...current, opt] : current.filter(i => i !== opt)});
                      }}
                      className="mt-0.5 rounded text-purple-500 focus:ring-purple-400 border-slate-300"
                    />
                    <span className="text-sm text-slate-600 group-hover:text-purple-600 transition">{opt}</span>
                  </label>
                ))}
              </div>
            ) : (
              <select className={inputClass} value={formData.affiliation} onChange={e => setFormData({...formData, affiliation: e.target.value})}>
                {getAffiliationOptions(formData.accountType).map((opt, idx) => <option key={idx} value={opt}>{opt}</option>)}
              </select>
            )}
          </div>
        </div>

        <div className="mt-4 p-4 bg-purple-50 rounded-2xl border border-purple-100">
           <label className="flex items-start gap-3 cursor-pointer">
             <input type="checkbox" className="mt-1 w-5 h-5 rounded text-purple-600 focus:ring-purple-500"
                checked={isConsented} onChange={e => setIsConsented(e.target.checked)} />
             <span className="text-sm text-slate-700 leading-relaxed font-medium">
               ข้าพเจ้าได้อ่านและยอมรับ <button type="button" onClick={() => setShowConsent(true)} className="text-purple-600 underline font-bold">เอกสารแสดงความยินยอม (Consent Form)</button> สำหรับการเก็บรวบรวมข้อมูลส่วนบุคคล
             </span>
           </label>
        </div>

        <button type="submit" disabled={loading || success || !isConsented} className="w-full bg-slate-800 text-white p-4 rounded-3xl font-bold hover:bg-slate-700 disabled:bg-slate-300 disabled:cursor-not-allowed transition-all shadow-md mt-6 text-base">
          สร้างบัญชีเลย! ✨
        </button>
      </form>

      {showConsent && (
         <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-sm">
            <div className="bg-white w-full max-w-4xl max-h-[90vh] overflow-y-auto rounded-3xl shadow-2xl animate-in zoom-in-95 duration-300 flex flex-col relative">
               <button onClick={() => setShowConsent(false)} className="absolute top-4 right-4 w-10 h-10 bg-slate-100 rounded-full flex items-center justify-center text-slate-500 hover:bg-rose-100 hover:text-rose-500 transition">
                  <X size={20} />
               </button>
               <div id="consent-modal-pdf">
                 <ConsentDocument 
                    name={formData.name} 
                    dateStr={new Date().toLocaleDateString('th-TH', { year: 'numeric', month: 'long', day: 'numeric' })}
                    onPrint={handlePrintModal}
                 />
               </div>
               <div className="p-6 md:p-8 bg-slate-50 border-t border-slate-100 flex justify-end gap-4 rounded-b-3xl">
                  <button onClick={() => setShowConsent(false)} className="px-6 py-3 bg-slate-200 text-slate-700 rounded-xl font-bold hover:bg-slate-300 transition">ปิดหน้าต่าง</button>
                  <button onClick={() => { setIsConsented(true); setShowConsent(false); }} className="px-6 py-3 bg-purple-600 text-white rounded-xl font-bold hover:bg-purple-700 shadow-md shadow-purple-200 transition">ฉันยอมรับเงื่อนไข</button>
               </div>
            </div>
         </div>
      )}
    </>
  );
}

// ==========================================
// ==========================================
// ST-5 TREND AREA CHART (STUDENT DASHBOARD)
// ==========================================
// ==========================================
// ST-5 TREND CHART (STUDENT & TEACHER UNIFIED VIEW)
// ==========================================
function StudentST5TrendChart({ 
  st5History, 
  studentName, 
  isSelfView = false 
}: { 
  st5History: any[]; 
  studentName?: string; 
  isSelfView?: boolean; 
}) {
  const getTs = (ts: any): number => {
    if (!ts) return 0;
    if (typeof ts === 'number') return ts;
    const num = Number(ts);
    if (!isNaN(num) && num > 100000000000) return num;
    const d = new Date(ts).getTime();
    return isNaN(d) ? 0 : d;
  };

  const trendData = useMemo(() => {
    if (!st5History || st5History.length === 0) return [];
    // เรียงตามเวลาจากอดีตไปปัจจุบัน (ครั้งที่ 1 ไปจนถึงครั้งล่าสุด)
    const sorted = [...st5History].sort((a, b) => getTs(a.timestamp) - getTs(b.timestamp));
    return sorted.map((item, idx) => {
      const score = Number(item.score) || 0;
      const status = calculateST5(score);
      const ms = getTs(item.timestamp);
      const dateFormatted = ms > 0
        ? new Date(ms).toLocaleDateString('th-TH', { day: 'numeric', month: 'short', year: '2-digit' })
        : '';
      const roundNum = idx + 1;
      return {
        roundNum,
        roundLabel: `ครั้งที่ ${roundNum}`,
        date: dateFormatted,
        fullLabel: `ครั้งที่ ${roundNum}${dateFormatted ? ` (${dateFormatted})` : ''}`,
        score,
        level: item.level || status.level,
        risk: status.risk,
        color: status.color,
        badge: status.badge,
        timestamp: ms,
        suggestion: item.suggestion || ''
      };
    });
  }, [st5History]);

  const stats = useMemo(() => {
    if (trendData.length === 0) return null;
    const initial = trendData[0];
    const latest = trendData[trendData.length - 1];
    const totalRounds = trendData.length;
    const avgScore = (trendData.reduce((sum, item) => sum + item.score, 0) / totalRounds).toFixed(1);
    const diff = latest.score - initial.score;
    const latestStatus = calculateST5(latest.score);

    const percentChange = initial.score > 0
      ? ((diff / initial.score) * 100)
      : (latest.score === 0 ? 0 : ((latest.score / 15) * 100));
    const percentChangeAbs = Math.abs(percentChange).toFixed(1);

    let analysis = '';
    if (isSelfView) {
      if (totalRounds === 1) {
        analysis = `ยินดีต้อนรับสู่การสำรวจใจตนเอง! คุณประเมินครั้งแรกได้คะแนน ${latest.score}/15 (${latestStatus.level}) เมื่อประเมินในครั้งถัดไป กราฟจะแสดงเส้นแนวโน้มการเปลี่ยนแปลงของสุขภาพใจให้อัตโนมัติค่ะ`;
      } else if (diff < 0) {
        analysis = `สุขภาพใจดีขึ้นอย่างเห็นได้ชัด! คะแนนความเครียดลดลง ${Math.abs(diff)} คะแนน (จากครั้งแรก ${initial.score} ➔ ครั้งล่าสุด ${latest.score}) ขอชื่นชมในการดูแลตนเองและปรับสมดุลอารมณ์ได้ยอดเยี่ยมค่ะ ✦`;
      } else if (diff > 0) {
        analysis = `คะแนนความเครียดเพิ่มขึ้น ${diff} คะแนน (จากครั้งแรก ${initial.score} ➔ ครั้งล่าสุด ${latest.score}) หากช่วงนี้มีเรื่องกังวลใจ อย่าเก็บไว้คนเดียวนะคะ สามารถพูดคุยปรึกษาคุณครู ผู้ปกครอง หรือสายด่วนสุขภาพจิต 1323 ได้เสมอค่ะ`;
      } else {
        analysis = `ระดับความเครียดคงที่อยู่ที่ ${latest.score}/15 (${latestStatus.level}) ตลอดการประเมิน ดูแลและรักษาสมดุลความสุขของตนเองอย่างสม่ำเสมอนะคะ`;
      }
    } else {
      if (totalRounds === 1) {
        analysis = `ประเมินครั้งแรกได้คะแนน ${latest.score}/15 (${latestStatus.level}) ให้ติดตามประเมินรอบถัดไปเพื่อเริ่มวิเคราะห์แนวโน้ม`;
      } else if (diff < 0) {
        analysis = `แนวโน้มดีขึ้น! คะแนนความเครียดลดลง ${Math.abs(diff)} คะแนน (จากครั้งแรก ${initial.score} ➔ ครั้งล่าสุด ${latest.score}) สะท้อนถึงการปรับเปลี่ยนเชิงบวกที่มีประสิทธิผล`;
      } else if (diff > 0) {
        analysis = `ควรเฝ้าระวัง: คะแนนความเครียดเพิ่มขึ้น ${diff} คะแนน (จากครั้งแรก ${initial.score} ➔ ครั้งล่าสุด ${latest.score}) แนะนำให้พูดคุยเพิ่มเติมและส่งเสริมกิจกรรมผ่อนคลาย`;
      } else {
        analysis = `ระดับความเครียดคงที่อยู่ที่ ${latest.score}/15 (${latestStatus.level}) ตลอดการประเมิน`;
      }
    }

    return {
      initial,
      latest,
      totalRounds,
      avgScore,
      diff,
      percentChange,
      percentChangeAbs,
      latestStatus,
      analysis
    };
  }, [trendData, isSelfView]);

  if (!st5History || st5History.length === 0) {
    return (
      <div className="bg-white p-6 md:p-8 rounded-[2.5rem] shadow-sm border border-slate-100 text-center">
        <div className="w-16 h-16 bg-purple-50 rounded-2xl flex items-center justify-center mx-auto mb-4 border border-purple-100 text-purple-400">
          <TrendingUp size={30} />
        </div>
        <h3 className="text-lg font-black text-slate-800 mb-1">
          {isSelfView ? 'ยังไม่มีประวัติการประเมินสุขภาพจิต (ST-5)' : 'ยังไม่มีข้อมูลแนวโน้มสุขภาพจิต (ST-5)'}
        </h3>
        <p className="text-sm text-slate-400 font-medium max-w-md mx-auto">
          {isSelfView 
            ? 'กดปุ่ม "+ ทำแบบประเมิน ST-5" ด้านบนเพื่อเริ่มบันทึกและดูกราฟพัฒนาการสุขภาพใจของคุณได้เลยค่ะ' 
            : 'เมื่อนักเรียนได้รับการประเมินสุขภาพจิต ST-5 กราฟเส้น (AreaChart) จะแสดงแนวโน้มคะแนนย้อนหลังและการวิเคราะห์พัฒนาการที่นี่โดยอัตโนมัติ'}
        </p>
      </div>
    );
  }

  const CustomTooltip = ({ active, payload }: any) => {
    if (active && payload && payload.length) {
      const data = payload[0].payload;
      return (
        <div className="bg-white/95 backdrop-blur-md p-4 rounded-2xl shadow-xl border border-purple-100 min-w-[210px] z-50">
          <div className="flex items-center justify-between border-b border-slate-100 pb-2 mb-2.5">
            <span className="text-xs font-black text-purple-700">{data.roundLabel}</span>
            {data.date && <span className="text-[11px] font-semibold text-slate-400">{data.date}</span>}
          </div>
          <div className="space-y-2">
            <div className="flex items-baseline justify-between gap-4">
              <span className="text-xs text-slate-500 font-medium">คะแนน ST-5:</span>
              <span className="text-base font-black text-slate-800">{data.score} <span className="text-[11px] text-slate-400 font-normal">/ 15</span></span>
            </div>
            <div className="flex items-center justify-between gap-4">
              <span className="text-xs text-slate-500 font-medium">ระดับความเครียด:</span>
              <span className={`text-[11px] font-bold px-2.5 py-0.5 rounded-full border shadow-xs ${data.color}`}>
                {data.level}
              </span>
            </div>
            {data.suggestion && (
              <div className="pt-2 border-t border-slate-100 text-[11px] text-slate-600 line-clamp-2 italic">
                <span className="font-bold text-purple-600 not-italic block mb-0.5">ข้อเสนอแนะความห่วงใย:</span>
                "{data.suggestion}"
              </div>
            )}
          </div>
        </div>
      );
    }
    return null;
  };

  return (
    <div className="bg-white p-6 md:p-8 rounded-[2.5rem] shadow-sm border border-slate-100 space-y-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-slate-100 pb-5">
        <div className="flex items-center gap-3">
          <div className="w-12 h-12 rounded-2xl bg-purple-50 text-purple-600 flex items-center justify-center border border-purple-100 shadow-sm shrink-0">
            <TrendingUp size={24} />
          </div>
          <div>
            <h3 className="text-xl font-black text-slate-800 flex items-center gap-2">
              {isSelfView 
                ? 'กราฟแนวโน้มความเครียด (ST-5) ของตนเอง' 
                : 'แนวโน้มคะแนนสุขภาพจิต ST-5 ย้อนหลัง'}
            </h3>
            <p className="text-xs text-slate-400 font-medium mt-0.5">
              {isSelfView 
                ? 'ติดตามพัฒนาการและทิศทางการเปลี่ยนแปลงคะแนนความเครียดของตนเองตามช่วงเวลา เช่นเดียวกับมุมมองการประเมินของครู (0-15 คะแนน)'
                : 'กราฟแสดงทิศทางการเปลี่ยนแปลงคะแนนความเครียดตามลำดับการประเมิน (0-15 คะแนน)'}
            </p>
          </div>
        </div>
        {stats && (
          <div className="flex items-center gap-2 self-start sm:self-center">
            <span className={`px-4 py-1.5 rounded-full text-xs font-bold border shadow-sm ${stats.latestStatus.color}`}>
              สถานะล่าสุด: {stats.latestStatus.level} ({stats.latest.score}/15)
            </span>
          </div>
        )}
      </div>

      {/* Quick Summary Metric Cards */}
      {stats && (
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
          <div className="bg-slate-50/70 p-4 rounded-2xl border border-slate-100">
            <span className="text-[11px] font-bold text-slate-400 block mb-1">จำนวนครั้งประเมิน</span>
            <span className="text-xl font-black text-slate-800">{stats.totalRounds} <span className="text-xs font-normal text-slate-400">ครั้ง</span></span>
          </div>
          <div className="bg-slate-50/70 p-4 rounded-2xl border border-slate-100">
            <span className="text-[11px] font-bold text-slate-400 block mb-1">คะแนนครั้งแรก</span>
            <div className="flex items-baseline gap-1">
              <span className="text-xl font-black text-slate-700">{stats.initial.score}</span>
              <span className="text-[11px] text-slate-400 font-medium">/ 15</span>
            </div>
          </div>
          <div className="bg-slate-50/70 p-4 rounded-2xl border border-slate-100">
            <span className="text-[11px] font-bold text-slate-400 block mb-1">คะแนนเฉลี่ย</span>
            <div className="flex items-baseline gap-1">
              <span className="text-xl font-black text-purple-600">{stats.avgScore}</span>
              <span className="text-[11px] text-slate-400 font-medium">/ 15</span>
            </div>
          </div>
          <div className="bg-slate-50/70 p-4 rounded-2xl border border-slate-100">
            <span className="text-[11px] font-bold text-slate-400 block mb-1">การเปลี่ยนแปลง</span>
            {stats.totalRounds > 1 ? (
              stats.diff < 0 ? (
                <div>
                  <span className="text-sm font-black text-teal-600 flex items-center gap-1">
                    <TrendingDown size={18} /> ลดลง {Math.abs(stats.diff)} คะแนน
                  </span>
                  <span className="text-[11px] font-bold text-teal-600 block mt-0.5">
                    (-{stats.percentChangeAbs}%)
                  </span>
                </div>
              ) : stats.diff > 0 ? (
                <div>
                  <span className="text-sm font-black text-rose-500 flex items-center gap-1">
                    <TrendingUp size={18} /> เพิ่ม {stats.diff} คะแนน
                  </span>
                  <span className="text-[11px] font-bold text-rose-500 block mt-0.5">
                    (+{stats.percentChangeAbs}%)
                  </span>
                </div>
              ) : (
                <div>
                  <span className="text-sm font-black text-slate-500 flex items-center gap-1">
                    <Minus size={18} /> คงที่ (0)
                  </span>
                  <span className="text-[11px] font-bold text-slate-400 block mt-0.5">
                    (0.0%)
                  </span>
                </div>
              )
            ) : (
              <span className="text-xs font-bold text-slate-400">ประเมินครั้งแรก</span>
            )}
          </div>
        </div>
      )}

      {/* AreaChart Container */}
      <div className="w-full bg-slate-50/50 p-4 md:p-6 rounded-3xl border border-slate-100">
        <div className="h-64 sm:h-72 w-full">
          <ResponsiveContainer width="100%" height="100%">
            <AreaChart data={trendData} margin={{ top: 15, right: 15, left: -15, bottom: 5 }}>
              <defs>
                <linearGradient id="st5UnifiedStudentGradient" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="5%" stopColor="#8b5cf6" stopOpacity={0.4} />
                  <stop offset="95%" stopColor="#8b5cf6" stopOpacity={0.02} />
                </linearGradient>
              </defs>

              {/* Shaded Threshold Zones */}
              <ReferenceArea {...({ y1: 0, y2: 4, fill: '#10b981', fillOpacity: 0.05 } as any)} />
              <ReferenceArea {...({ y1: 4, y2: 7, fill: '#f59e0b', fillOpacity: 0.05 } as any)} />
              <ReferenceArea {...({ y1: 7, y2: 9, fill: '#f97316', fillOpacity: 0.06 } as any)} />
              <ReferenceArea {...({ y1: 9, y2: 15, fill: '#ef4444', fillOpacity: 0.07 } as any)} />

              <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" vertical={false} />
              <XAxis 
                dataKey="roundLabel" 
                tickLine={false} 
                axisLine={{ stroke: '#cbd5e1' }}
                tick={{ fontSize: 12, fill: '#64748b', fontWeight: 600 }}
              />
              <YAxis 
                domain={[0, 15]} 
                ticks={[0, 4, 7, 9, 15]} 
                tickLine={false} 
                axisLine={{ stroke: '#cbd5e1' }}
                tick={{ fontSize: 11, fill: '#64748b', fontWeight: 600 }}
              />
              <Tooltip content={(props: any) => <CustomTooltip {...props} />} />
              <ReferenceLine y={4} stroke="#14b8a6" strokeDasharray="4 4" strokeWidth={1.5} label={{ value: 'เครียดน้อย (≤4)', position: 'insideTopRight', fill: '#0d9488', fontSize: 10, fontWeight: 700 }} />
              <ReferenceLine y={7} stroke="#f59e0b" strokeDasharray="4 4" strokeWidth={1.5} label={{ value: 'เครียดปานกลาง (≤7)', position: 'insideTopRight', fill: '#d97706', fontSize: 10, fontWeight: 700 }} />
              <ReferenceLine y={9} stroke="#f43f5e" strokeDasharray="4 4" strokeWidth={1.5} label={{ value: 'เครียดมาก (≤9)', position: 'insideTopRight', fill: '#e11d48', fontSize: 10, fontWeight: 700 }} />
              <Area 
                type="monotone" 
                dataKey="score" 
                stroke="#8b5cf6" 
                strokeWidth={3} 
                fill="url(#st5UnifiedStudentGradient)" 
                activeDot={{ r: 6, fill: '#8b5cf6', stroke: '#ffffff', strokeWidth: 3 }}
                dot={{ r: 4, fill: '#8b5cf6', stroke: '#ffffff', strokeWidth: 2 }}
              />
            </AreaChart>
          </ResponsiveContainer>
        </div>

        {/* Legend for ST-5 Thresholds */}
        <div className="flex flex-wrap items-center justify-between gap-3 mt-4 pt-4 border-t border-slate-200/60 text-xs">
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-slate-400 font-bold text-[11px]">เกณฑ์ระดับคะแนน ST-5:</span>
            <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-teal-50 text-teal-700 text-[11px] font-bold border border-teal-200">
              <span className="w-2 h-2 rounded-full bg-teal-500"></span> 0-4 เครียดน้อย (ปกติ)
            </span>
            <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-amber-50 text-amber-700 text-[11px] font-bold border border-amber-200">
              <span className="w-2 h-2 rounded-full bg-amber-400"></span> 5-7 เครียดปานกลาง
            </span>
            <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-rose-50 text-rose-700 text-[11px] font-bold border border-rose-200">
              <span className="w-2 h-2 rounded-full bg-rose-400"></span> 8-9 เครียดมาก
            </span>
            <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-red-50 text-red-700 text-[11px] font-bold border border-red-200">
              <span className="w-2 h-2 rounded-full bg-red-500"></span> 10-15 เครียดมากที่สุด
            </span>
          </div>
          {stats.totalRounds === 1 && (
            <span className="text-[11px] text-purple-600 font-semibold italic">
              * ประเมินครั้งถัดไปเพื่อแสดงกราฟเปรียบเทียบแนวโน้ม
            </span>
          )}
        </div>
      </div>

      {/* Percentage Change Summary Card (Beneath Chart) */}
      {stats && (
        <div className={`p-4 md:p-5 rounded-2xl border transition-all ${
          stats.totalRounds === 1 
            ? 'bg-slate-50/80 border-slate-200/80 text-slate-700'
            : stats.diff < 0 
              ? 'bg-gradient-to-r from-emerald-50/90 via-teal-50/50 to-white border-emerald-200 text-emerald-950 shadow-xs'
              : stats.diff > 0 
                ? 'bg-gradient-to-r from-rose-50/90 via-orange-50/50 to-white border-rose-200 text-rose-950 shadow-xs'
                : 'bg-slate-50/90 border-slate-200 text-slate-800'
        }`}>
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="flex items-center gap-3">
              <div className={`w-11 h-11 rounded-2xl flex items-center justify-center shrink-0 shadow-2xs ${
                stats.totalRounds === 1 
                  ? 'bg-purple-100 text-purple-600'
                  : stats.diff < 0 
                    ? 'bg-emerald-100 text-emerald-600' 
                    : stats.diff > 0 
                      ? 'bg-rose-100 text-rose-600' 
                      : 'bg-slate-200 text-slate-600'
              }`}>
                {stats.totalRounds === 1 ? <Target size={22} /> :
                 stats.diff < 0 ? <TrendingDown size={22} /> :
                 stats.diff > 0 ? <TrendingUp size={22} /> :
                 <Minus size={22} />}
              </div>
              <div>
                <span className="text-[11px] font-extrabold uppercase tracking-wider text-slate-500 block">
                  อัตราการเปลี่ยนแปลงคะแนนความเครียด (Percentage Change)
                </span>
                <p className="text-xs md:text-sm font-bold text-slate-800 mt-0.5">
                  {stats.totalRounds === 1 ? (
                    <span>บันทึกคะแนนรอบแรกเป็นฐานข้อมูลเริ่มต้น: <strong>{stats.initial.score} / 15 คะแนน</strong></span>
                  ) : (
                    <span>
                      จากครั้งแรก <strong>{stats.initial.score} คะแนน</strong> {stats.initial.date ? `(${stats.initial.date})` : ''} ➔ ครั้งล่าสุด <strong>{stats.latest.score} คะแนน</strong> {stats.latest.date ? `(${stats.latest.date})` : ''}
                    </span>
                  )}
                </p>
              </div>
            </div>

            {/* Percentage Highlight Badge */}
            <div className="self-start sm:self-center shrink-0">
              {stats.totalRounds > 1 ? (
                <div className={`inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl font-black text-sm border shadow-2xs ${
                  stats.diff < 0 
                    ? 'bg-emerald-500 text-white border-emerald-600 shadow-emerald-100'
                    : stats.diff > 0 
                      ? 'bg-rose-500 text-white border-rose-600 shadow-rose-100' 
                      : 'bg-slate-200 text-slate-700 border-slate-300'
                }`}>
                  {stats.diff < 0 ? <TrendingDown size={16} /> :
                   stats.diff > 0 ? <TrendingUp size={16} /> :
                   <Minus size={16} />}
                  <span>
                    {stats.diff < 0 ? `ลดลง ${stats.percentChangeAbs}%` :
                     stats.diff > 0 ? `เพิ่มขึ้น ${stats.percentChangeAbs}%` :
                     'คงที่ 0.0%'}
                  </span>
                </div>
              ) : (
                <span className="inline-flex items-center gap-1 px-3 py-1 rounded-xl text-xs font-bold bg-white text-purple-700 border border-purple-200">
                  รอบฐานข้อมูล (Baseline)
                </span>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Analysis Insight Box */}
      {stats && (
        <div className="p-4 bg-purple-50/70 rounded-2xl border border-purple-100 flex items-start gap-3">
          <Sparkles size={18} className="text-purple-600 shrink-0 mt-0.5" />
          <div className="space-y-0.5">
            <span className="text-[11px] font-black text-purple-800 uppercase tracking-wider block">
              บทวิเคราะห์แนวโน้มสุขภาพจิต
            </span>
            <p className="text-xs font-semibold text-purple-900 leading-relaxed">
              {stats.analysis}
            </p>
          </div>
        </div>
      )}
    </div>
  );
}

// USER DASHBOARD
// ==========================================
function UserDashboard({ users, profile, st5Data, behaviorData, triggerAlert, triggerConfirm }) {
  const [showST5, setShowST5] = useState(false);
  const myAdmins = users?.filter(u => u.role === 'admin' && u.affiliation === profile.affiliation && u.status === 'approved') || [];
  const projectMentors = users?.filter(u => u.role === 'superadmin') || [];

  const [st5Result, setSt5Result] = useState(null);
  const [editingST5, setEditingST5] = useState(null); 
  const myHistory = useMemo(() => {
    const parseTs = (ts: any): number => {
      if (!ts) return 0;
      if (typeof ts === 'number') return ts;
      const n = Number(ts);
      if (!isNaN(n) && n > 100000000000) return n;
      const parsed = new Date(ts).getTime();
      return isNaN(parsed) ? 0 : parsed;
    };

    return (st5Data || [])
      .filter((d: any) => {
        const pId = String(profile?.id || '').trim().toLowerCase();
        const pUsername = String(profile?.username || '').trim().toLowerCase();
        const pName = String(profile?.rawName || profile?.name || '').trim().toLowerCase();
        
        const dUid = String(d.uid || '').trim().toLowerCase();
        const dUserId = String(d.userId || '').trim().toLowerCase();
        const dUsername = String(d.username || '').trim().toLowerCase();
        const dUserName = String(d.rawUserName || d.userName || '').trim().toLowerCase();
        const dName = String(d.name || '').trim().toLowerCase();

        return (
          (pId && (dUid === pId || dUserId === pId)) ||
          (pUsername && (dUid === pUsername || dUsername === pUsername || dUserId === pUsername)) ||
          (pName && (dUserName === pName || dName === pName))
        );
      })
      .sort((a: any, b: any) => parseTs(b.timestamp) - parseTs(a.timestamp));
  }, [st5Data, profile]);

  const handleSubmitST5 = async (answers: number[], score: number, customTimestamp?: number) => {
    const st5Obj = calculateST5(score);
    const finalTimestamp = customTimestamp || (editingST5 ? editingST5.timestamp : Date.now());
    const payload = { uid: profile.id, userId: profile.id, userName: profile.rawName || profile.name, answers, score, level: st5Obj.level, timestamp: finalTimestamp, suggestion: editingST5 ? editingST5.suggestion : '' };
    
    if (editingST5) {
       await updateDoc(doc(db, 'artifacts', appId, 'public', 'data', 'st5', editingST5.id), payload);
       triggerAlert('แก้ไขข้อมูลการคัดกรอง ST-5 เรียบร้อยแล้วค่ะ', 'success');
       setEditingST5(null);
    } else {
       await addDoc(collection(db, 'artifacts', appId, 'public', 'data', 'st5'), payload);
       syncToGoogleSheet('ST5', payload);
       triggerAlert('บันทึกผลการคัดกรอง ST-5 ลงระบบและ Google Sheets เรียบร้อยแล้วค่ะ', 'success');
       setSt5Result({ score, ...st5Obj }); 
    }
    setShowST5(false);
  };


  return (
    <div className="space-y-6">
      <div className="flex flex-col md:flex-row md:justify-between md:items-end gap-4 bg-white p-6 rounded-[2rem] shadow-sm border border-slate-100">
        <div>
          <div className="flex items-center gap-3 flex-wrap">
            <h2 className="text-2xl md:text-3xl font-extrabold text-slate-800 tracking-tight flex items-center gap-3">
               <Star className="text-amber-400 fill-amber-400" size={28}/> พื้นที่ของฉัน
            </h2>
            <PrivacyToggleButton />
          </div>
          <p className="text-slate-500 text-sm mt-1">ยินดีต้อนรับกลับมานะ สำรวจสุขภาพใจของคุณกันเถอะ</p>
        </div>
        
        <div className="flex-1 w-full md:w-auto mt-4 md:mt-0 flex flex-col md:flex-row gap-3">
           {myAdmins.length > 0 && (
             <div className="bg-sky-50 border border-sky-100 p-3 rounded-2xl flex-1">
                <p className="text-[10px] font-bold text-sky-600 mb-1">ครู/ผู้รับผิดชอบ (Admin)</p>
                <div className="flex flex-wrap gap-2">
                  {myAdmins.map(a => (
                     <span key={a.id} className="text-xs font-medium text-slate-700 bg-white px-2 py-1 rounded-lg border border-sky-100">{a.name}</span>
                  ))}
                </div>
             </div>
           )}
           {projectMentors.length > 0 && (
             <div className="bg-purple-50 border border-purple-100 p-3 rounded-2xl flex-1">
                <p className="text-[10px] font-bold text-purple-600 mb-1">พี่เลี้ยงโครงการ</p>
                <div className="flex flex-wrap gap-2">
                  {projectMentors.map(m => (
                     <span key={m.id} className="text-xs font-medium text-slate-700 bg-white px-2 py-1 rounded-lg border border-purple-100">{m.name}</span>
                  ))}
                </div>
             </div>
           )}
        </div>
        {!showST5 && !st5Result && (
           <button onClick={() => setShowST5(true)} className="bg-gradient-to-r from-sky-400 to-indigo-400 text-white px-6 py-3.5 rounded-2xl text-sm font-bold hover:opacity-90 shadow-lg shadow-sky-200 transition transform hover:-translate-y-0.5">
             + ทำแบบประเมิน ST-5 
           </button>
        )}
      </div>

      {/* POPUP MODAL: แสดงผลลัพธ์ ST-5 ย้อนหลังหรือหลังทำทันที */}
      {st5Result && (
        <ST5ResultModal result={st5Result} isTeacherView={false} onSummaryClose={() => setSt5Result(null)} />
      )}
      
      {showST5 && !st5Result && (
        <ST5Form onSubmit={handleSubmitST5} onCancel={() => { setShowST5(false); setEditingST5(null); }} initialData={editingST5} />
      )}

      {!showST5 && !st5Result && (
        <>
          {/* ST-5 Stress Trend AreaChart */}
          <StudentST5TrendChart st5History={myHistory} studentName={profile?.name} isSelfView={true} />

          <div className="bg-white p-6 md:p-8 rounded-[2rem] shadow-sm border border-slate-100">
            <h3 className="text-lg font-bold flex items-center gap-2 text-slate-700 mb-6"><FileText className="text-sky-400"/> ประวัติการประเมินของคุณ</h3>
          {myHistory.length === 0 ? (
            <div className="text-center py-16 bg-slate-50/50 rounded-3xl border-2 border-dashed border-slate-200">
              <Smile className="mx-auto text-slate-300 mb-4" size={56} strokeWidth={1.5} />
              <p className="text-slate-500 font-medium">ยังไม่มีข้อมูลเลย ลองทำแบบประเมินครั้งแรกดูสิ</p>
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-sm min-w-[600px]">
                <thead>
                  <tr className="border-b-2 border-slate-100">
                    <th className="p-4 font-bold text-slate-400 uppercase tracking-wider text-xs">ครั้งที่ / วันที่</th>
                    <th className="p-4 font-bold text-slate-400 uppercase tracking-wider text-xs text-center">คะแนนรวม</th>
                    <th className="p-4 font-bold text-slate-400 uppercase tracking-wider text-xs">ระดับความเครียด</th>
                    <th className="p-4 font-bold text-slate-400 uppercase tracking-wider text-xs">ข้อเสนอแนะความห่วงใย</th>
                    <th className="p-4 font-bold text-slate-400 uppercase tracking-wider text-xs text-center">จัดการ</th>
                  </tr>
                </thead>
                <tbody>
                  {myHistory.map((item, idx) => {
                    const status = calculateST5(item.score);
                    return (
                      <tr key={idx} className="border-b border-slate-50 hover:bg-slate-50/50 transition">
                        <td className="p-4">
                          <div className="font-bold text-sky-500">ครั้งที่ {myHistory.length - idx}</div>
                          <div className="text-xs text-slate-400 mt-0.5">{new Date(item.timestamp).toLocaleDateString('th-TH')}</div>
                        </td>
                        <td className="p-4 text-center font-black text-slate-700 text-lg">{item.score}</td>
                        <td className="p-4">
                          <span className={`px-4 py-1.5 rounded-full text-xs font-bold border ${status.color}`}>
                            {item.level || status.level}
                          </span>
                        </td>
                        <td className="p-4">
                          {item.suggestion ? (
                            <div className="bg-indigo-50 border border-indigo-100 p-3 rounded-2xl text-indigo-700 text-sm leading-relaxed">
                              {item.suggestion}
                            </div>
                          ) : (
                            <span className="text-slate-300 italic text-xs">คุณครูกำลังพิจารณาข้อมูล...</span>
                          )}
                        </td>
                        <td className="p-4 text-center">
                          <div className="flex items-center justify-center gap-2">
                            <button onClick={() => { setEditingST5(item); setShowST5(true); }} className="text-xs bg-sky-50 text-sky-600 px-3 py-1.5 border border-sky-200 rounded-full hover:bg-sky-100 transition font-bold shadow-sm">
                              แก้ไข
                            </button>

                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>
        </>
      )}
    </div>
  );
}

// ==========================================
// ACADEMIC REPORT MODAL COMPONENT (ST-5) - TRUE POPUP OVERLAY
// ==========================================
function ST5ResultModal({ result, isTeacherView, onSummaryClose }) {
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/50 backdrop-blur-sm animate-in fade-in duration-200 overflow-y-auto">
      <div className="relative w-full max-w-3xl bg-white border-2 border-purple-100 p-6 md:p-8 rounded-[2.5rem] shadow-2xl space-y-6 my-8 max-h-[90vh] overflow-y-auto custom-scrollbar animate-in zoom-in-95 duration-300">
        
        {/* Close Button Icon */}
        <button 
          onClick={onSummaryClose} 
          className="absolute top-4 right-4 p-2 text-slate-400 hover:text-rose-500 hover:bg-rose-50 rounded-full transition-all"
        >
          <XCircle size={28} />
        </button>

        <div className="flex items-center gap-3 border-b pb-4">
          <div className="w-10 h-10 bg-purple-100 text-purple-600 rounded-xl flex items-center justify-center">
            <Sparkles size={20}/>
          </div>
          <div>
            <h4 className="font-black text-lg text-slate-800">รายงานผลลัพธ์และคู่มือแนวทางตามหลักวิชาการ</h4>
            <p className="text-xs text-slate-400">อ้างอิงหลักเกณฑ์การคัดกรองกรมสุขภาพจิต กระทรวงสาธารณสุข</p>
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-4 items-center bg-slate-50 p-5 rounded-3xl border border-slate-100">
          <div className="text-center md:border-r border-slate-200 py-2">
            <p className="text-xs font-bold text-slate-400 uppercase tracking-wider">คะแนนรวมความเครียด</p>
            <p className="text-5xl font-black text-slate-800 mt-1">{result.score}</p>
            <p className="text-[11px] text-slate-400 mt-1">(คะแนนเต็ม 15 คะแนน)</p>
          </div>
          <div className="md:col-span-2 px-2 md:px-6">
            <p className="text-xs font-bold text-slate-400 uppercase tracking-wider">ผลประเมินระดับความเครียด</p>
            <div className="flex items-center gap-3 mt-2">
              <span className={`px-4 py-1.5 rounded-full text-sm font-black border ${result.color}`}>
                {result.level}
              </span>
            </div>
            <p className="text-xs text-slate-500 mt-2 leading-relaxed font-medium">
              {result.risk === 'Low' && "ระดับสุขภาพจิตอยู่ในเกณฑ์ปกติ มีความยืดหยุ่นทางอารมณ์ที่ดี ควรสรักษาสุขภาพใจเชิงรุกอย่างต่อเนื่อง"}
              {result.risk === 'Medium' && "พบภาวะความเครียดสะสมปานกลาง อาจมีปัจจัยกระตุ้นชั่วคราว ควรใช้กระบวนการดูแลและผ่อนคลายความตึงเครียด"}
              {result.risk === 'High' && "⚠️ ระดับความเครียดสูง มีผลกระทบต่อระบบสมาธิหรือการดำเนินชีวิต ควรรับคำปรึกษาประคับประคองใจเชิงลึก"}
              {result.risk === 'Severe' && "🚨 วิกฤตสุขภาพใจระดับรุนแรงสูงสุด จำเป็นต้องเข้าสู่ระบบช่วยเหลือส่งต่อทางการแพทย์และการดูแลใกล้ชิด"}
            </p>
          </div>
        </div>

        {/* ควบคุมการแสดงผลตามสิทธิ์ในการมองเห็นแนวทางปฏิบัติ */}
        <div className={`grid grid-cols-1 ${isTeacherView ? 'md:grid-cols-2' : ''} gap-6`}>
          {/* สำหรับผู้รับการประเมิน */}
          <div className="bg-sky-50/50 border border-sky-100 p-5 rounded-3xl space-y-3">
            <h5 className="font-bold text-sky-700 text-sm flex items-center gap-2"><Smile size={18} className="text-sky-500"/> แนวปฏิบัติสำหรับคุณ (ผู้รับการประเมิน)</h5>
            <ul className="text-xs text-slate-600 space-y-2.5 list-none pl-1">
              {result.guideUser.map((g, i) => (
                <li key={i} className="flex items-start gap-2 leading-relaxed">
                  <span className="text-sky-400 font-bold shrink-0 mt-0.5">✦</span> <span>{g}</span>
                </li>
              ))}
            </ul>
          </div>

          {/* แสดงเฉพาะผู้ใช้งานระดับครู/ผู้รับผิดชอบ (Admin, Superadmin) เท่านั้น */}
          {isTeacherView && (
            <div className="bg-purple-50/50 border border-purple-100 p-5 rounded-3xl space-y-3 animate-in fade-in">
              <h5 className="font-bold text-purple-700 text-sm flex items-center gap-2"><UserCheck size={18} className="text-purple-500"/> แนวปฏิบัติสำหรับ คุณครู/ผู้รับผิดชอบ</h5>
              <ul className="text-xs text-slate-600 space-y-2.5 list-none pl-1">
                {result.guideAdmin.map((g, i) => (
                  <li key={i} className="flex items-start gap-2 leading-relaxed">
                    <span className="text-purple-400 font-bold shrink-0 mt-0.5">✔</span> <span className="text-slate-800 font-semibold">{g}</span>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </div>

        <div className="flex justify-end pt-2 border-t">
          <button 
            onClick={onSummaryClose}
            className="px-6 py-3 bg-purple-500 hover:bg-purple-600 text-white font-bold rounded-2xl shadow-md transition-all text-sm"
          >
            ตกลงและรับทราบแนวทาง
          </button>
        </div>
      </div>
    </div>
  );
}

// ==========================================
// ACADEMIC REPORT COMPONENT (BEHAVIOR) - TRUE POPUP OVERLAY
// ==========================================
function BehaviorResultSummary({ selections, onSummaryClose }) {
  const desCount = selections.desirable?.length || 0;
  const undCount = selections.undesirable?.length || 0;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/50 backdrop-blur-sm animate-in fade-in duration-200 overflow-y-auto">
      <div className="relative w-full max-w-2xl bg-white border-2 border-teal-100 p-6 md:p-8 rounded-[2.5rem] shadow-2xl space-y-6 my-8 max-h-[90vh] overflow-y-auto custom-scrollbar animate-in zoom-in-95 duration-300">
        
        {/* Close Button Icon */}
        <button 
          onClick={onSummaryClose} 
          className="absolute top-4 right-4 p-2 text-slate-400 hover:text-rose-500 hover:bg-rose-50 rounded-full transition-all"
        >
          <XCircle size={28} />
        </button>

        <div className="flex justify-between items-center border-b pb-4">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 bg-teal-100 text-teal-600 rounded-xl flex items-center justify-center">
              <ClipboardList size={20}/>
            </div>
            <div>
              <h4 className="font-black text-lg text-slate-800">ผลการวิเคราะห์และข้อเสนอแนะเชิงพฤติกรรม</h4>
              <p className="text-xs text-slate-400">กลยุทธ์เสริมสร้างพฤติกรรมเชิงบวกและปรับเปลี่ยนพฤติกรรมเสี่ยง</p>
            </div>
          </div>
        </div>

        <div className="grid grid-cols-2 gap-4">
          <div className="p-4 bg-teal-50/50 border border-teal-100 rounded-2xl text-center">
            <p className="text-xs font-bold text-teal-600 uppercase tracking-wide">พฤติกรรมน่าชื่นชมที่พบ</p>
            <p className="text-3xl font-black text-teal-700 mt-1">{desCount} <span className="text-xs font-normal text-slate-400">รายการ</span></p>
          </div>
          <div className="p-4 bg-rose-50/50 border border-rose-100 rounded-2xl text-center">
            <p className="text-xs font-bold text-rose-600 uppercase tracking-wide">พฤติกรรมเฝ้าระวังที่พบ</p>
            <p className="text-3xl font-black text-rose-700 mt-1">{undCount} <span className="text-xs font-normal text-slate-400">รายการ</span></p>
          </div>
        </div>

        <div className="space-y-4">
          <div className="bg-slate-50 p-5 rounded-3xl border border-slate-100 space-y-2">
            <p className="text-sm font-bold text-slate-700 flex items-center gap-2"><Smile size={16} className="text-teal-500"/> แนวทางปฏิบัติและพัฒนาการสำหรับผู้รับการประเมิน:</p>
            <p className="text-xs text-slate-600 leading-relaxed font-semibold">
              {undCount === 0 
                ? "ยินดีด้วย! คุณมีพัฒนาการและทักษะทางสังคมที่ยอดเยี่ยม รักษาความมีวินัย จิตสาธารณะ และการใฝ่รู้เช่นนี้ไว้ เพื่อเป็นแบบอย่างที่ดีแก่กลุ่มเพื่อนและชุมชนต่อไป"
                : "รับรู้และยอมรับพฤติกรรมบางประการที่อาจส่งผลกระทบต่อการเรียนหรือความสัมพันธ์ พยายามเปิดใจรับฟังคำแนะนำของคุณครู เข้าร่วมกิจกรรมสันทนาการเชิงสร้างสรรค์เพื่อระบายออกทางอารมณ์อย่างถูกวิธี"
              }
            </p>
          </div>

          <div className="bg-indigo-50/50 p-5 rounded-3xl border border-indigo-100 space-y-3">
            <p className="text-sm font-bold text-indigo-700 flex items-center gap-2"><Lightbulb size={16} className="text-indigo-500"/> แนวทางวิชาการและ Action Plan สำหรับ คุณครู/ผู้รับผิดชอบ:</p>
            <div className="text-xs text-slate-600 space-y-2 leading-relaxed pl-1">
              {desCount > 0 && (
                <div className="flex items-start gap-2">
                  <span className="text-teal-500 font-bold">▶</span>
                  <span><strong>การเสริมแรงเชิงบวก (Positive Reinforcement):</strong> ให้การชื่นชมอย่างเฉพาะเจาะจงในพฤติกรรมพึงประสงค์ที่นักเรียนทำสำเร็จ เพื่อกระตุ้นให้เกิดพฤติกรรมดีซ้ำ</span>
                </div>
              )}
              {undCount > 0 && (
                <>
                  <div className="flex items-start gap-2">
                    <span className="text-rose-500 font-bold">▶</span>
                    <span><strong>ปรับเปลี่ยนพฤติกรรม (Behavior Modification):</strong> หลีกเลี่ยงการทำโทษด้วยวิธีรุนแรงหรือประจานต่อหน้ากลุ่มเพื่อน ให้ใช้การเจรจาส่วนตัวเพื่อวิเคราะห์สาเหตุรากเหง้า (Root Cause)</span>
                  </div>
                  <div className="flex items-start gap-2">
                    <span className="text-rose-500 font-bold">▶</span>
                    <span><strong>การจัดกิจกรรมทดแทน (Alternative Activities):</strong> เบี่ยงเบนความสนใจจากพฤติกรรมเสี่ยง (เช่น ติดโซเชียล/หนีเรียน) มาเป็นการมอบหมายภารกิจพิเศษที่นักเรียนถนัด เช่น กิจกรรมจิตอาสา กีฬา หรือศิลปะ</span>
                  </div>
                </>
              )}
              {desCount === 0 && undCount === 0 && (
                <div className="flex items-start gap-2">
                  <span className="text-slate-400 font-bold">▶</span>
                  <span>ไม่พบพฤติกรรมบ่งชี้ที่ชัดเจน เน้นการสังเกตพฤติกรรมในชั้นเรียนทั่วไปและการสร้างสัมพันธภาพที่ดี</span>
                </div>
              )}
            </div>
          </div>
        </div>

        <div className="flex justify-end pt-2 border-t">
          <button 
            onClick={onSummaryClose}
            className="px-6 py-3 bg-teal-500 hover:bg-teal-600 text-white font-bold rounded-2xl shadow-md transition-all text-sm"
          >
            รับทราบและปิดหน้ารายงาน
          </button>
        </div>
      </div>
    </div>
  );
}
// ==========================================
// 📊 COMPONENT: FOLLOW-UP TRACKER VIEW (จำแนกและกรองข้อมูลรายการติดตามครั้งที่)
// ==========================================
function FollowUpTrackerView({ 
  students, 
  st5Data, 
  behaviorData, 
  onSelectStudent, 
  showAffiliation = false,
  title = "ระบบติดตามและจำแนกผลการประเมิน",
  subtitle = "วิเคราะห์ข้อมูลการคัดกรองสุขภาพจิต (ST-5) และประวัติการประเมินพฤติกรรม แยกตามรายการติดตามครั้งที่",
  availableAffiliations,
  selectedAffiliation = 'all',
  onAffiliationChange
}: {
  students: any[];
  st5Data: any[];
  behaviorData: any[];
  onSelectStudent?: (userId: string) => void;
  showAffiliation?: boolean;
  title?: string;
  subtitle?: string;
  availableAffiliations?: string[];
  selectedAffiliation?: string;
  onAffiliationChange?: (aff: string) => void;
}) {
  const [activeTab, setActiveTab] = useState<'rounds' | 'comparison' | 'behaviors'>('rounds');
  const [selectedRound, setSelectedRound] = useState<string>('all'); // 'all', '1', '2', '3', '4+', 'latest'
  const [selectedTrend, setSelectedTrend] = useState<string>('all'); // 'all', 'improved', 'stable', 'worsened' (or behavior type in 'behaviors' tab)
  const [selectedRisk, setSelectedRisk] = useState<string>('all'); // 'all', 'Low', 'Medium', 'High', 'Severe'
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [viewingBehaviorSelections, setViewingBehaviorSelections] = useState<any>(null);

  // ตัวกรองรอบการประเมินสำหรับกล่องสรุปสุขภาพจิตแยกสี (ST-5 Color Summary by Round)
  const [mentalSummaryRound, setMentalSummaryRound] = useState<string>('latest'); // 'latest', '1', '2', '3', ...
  const [expandedColorGroup, setExpandedColorGroup] = useState<string | null>(null);
  const [copiedSummary, setCopiedSummary] = useState<boolean>(false);
  
  // Pagination State
  const [currentPage, setCurrentPage] = useState<number>(1);
  const [pageSize, setPageSize] = useState<number>(25);

  // รีเซ็ตหน้ากลับเป็นหน้า 1 เมื่อมีการเปลี่ยน Filter หรือสลับ Tab
  useEffect(() => {
    setCurrentPage(1);
  }, [activeTab, selectedRound, selectedTrend, selectedRisk, searchQuery, selectedAffiliation, pageSize]);

  useEffect(() => {
    setExpandedColorGroup(null);
  }, [mentalSummaryRound, selectedAffiliation]);

  // ฟังก์ชันแปลง Timestamp ให้อยู่ในรูปตัวเลข (Milliseconds) อย่างปลอดภัย
  const getSafeTimestamp = (t: any): number => {
    if (!t) return 0;
    if (typeof t === 'number') return t;
    if (t?.toMillis && typeof t.toMillis === 'function') return t.toMillis();
    if (t?.seconds) return t.seconds * 1000;
    const d = new Date(t).getTime();
    return isNaN(d) ? 0 : d;
  };

  // ฟังก์ชันตรวจสอบสังกัด/โรงเรียน รองรับทั้ง String, Array และ Comma-separated อย่างปลอดภัย
  const matchAffiliation = (studentAff: any, targetAff?: any) => {
    if (!targetAff || targetAff === 'all') return true;
    if (!studentAff) return false;
    
    // Normalize targetAff safely without calling trim on non-string
    const targetStr = (Array.isArray(targetAff) ? targetAff.join(',') : String(targetAff || '')).trim().toLowerCase();
    if (!targetStr || targetStr === 'all') return true;

    // Normalize student affiliations safely
    const studentList: string[] = Array.isArray(studentAff)
      ? studentAff.map(a => String(a || '').trim().toLowerCase())
      : String(studentAff || '').split(',').map(a => a.trim().toLowerCase());

    const targetList: string[] = targetStr.split(',').map(a => a.trim()).filter(Boolean);

    return studentList.some(s => targetList.some(t => s === t || s.includes(t) || t.includes(s)));
  };

  // 1. ประมวลผลข้อมูลการติดตามทั้งหมด (Memoized Data Processing)
  const { allRoundsData, comparisonData, behaviorHistoryData, summaryStats } = useMemo(() => {
    const rounds: any[] = [];
    const comparisons: any[] = [];
    const behaviorRecords: any[] = [];
    
    let countR1 = 0;
    let countR2 = 0;
    let countR3Plus = 0;
    let countImproved = 0;
    const latestRiskCounts: Record<'Low' | 'Medium' | 'High' | 'Severe', number> = {
      Low: 0,
      Medium: 0,
      High: 0,
      Severe: 0
    };

    const targetStudents = (selectedAffiliation && selectedAffiliation !== 'all')
      ? students.filter(s => matchAffiliation(s.affiliation, selectedAffiliation))
      : students;

    targetStudents.forEach(student => {
      // ดึง ST-5 ของนักเรียน เรียงตามเวลาเก่า -> ใหม่ (index 0 = ครั้งที่ 1 ประเมินแรกเริ่ม)
      const userSt5 = st5Data
        .filter(d => String(d.uid) === String(student.id) || String(d.userId) === String(student.id) || ((d.rawUserName || d.userName) && (d.rawUserName || d.userName) === (student.rawName || student.name)))
        .sort((a, b) => getSafeTimestamp(a.timestamp) - getSafeTimestamp(b.timestamp));

      const totalRounds = userSt5.length;
      if (totalRounds >= 1) countR1++;
      if (totalRounds >= 2) countR2++;
      if (totalRounds >= 3) countR3Plus++;

      // คำนวณระดับความเครียด ST-5 ล่าสุดของนักเรียนคนนี้ (Latest ST-5 Stress Level)
      const latestSt5Record = totalRounds > 0 ? userSt5[totalRounds - 1] : null;
      const latestScore = latestSt5Record ? (parseInt(latestSt5Record.score) || 0) : null;
      const latestStatus = latestScore !== null ? calculateST5(latestScore) : null;
      if (latestStatus?.risk && latestStatus.risk in latestRiskCounts) {
        latestRiskCounts[latestStatus.risk as 'Low' | 'Medium' | 'High' | 'Severe']++;
      }

      // ดึงพฤติกรรมของนักเรียนคนนี้ เรียงตามเวลาเก่า -> ใหม่
      const userBehaviors = behaviorData
        .filter(d => isBehaviorForStudent(d, student))
        .sort((a, b) => getSafeTimestamp(a.timestamp) - getSafeTimestamp(b.timestamp));

      const positiveBehaviors = userBehaviors.filter(d => extractBehaviorSelections(d).desirable.length > 0);

      // แจกแจงประวัติการประเมินพฤติกรรมรายครั้งของนักเรียนคนนี้
      const totalBehaviorRounds = userBehaviors.length;
      userBehaviors.forEach((beh, bIdx) => {
        const bRoundNum = bIdx + 1;
        const bTs = getSafeTimestamp(beh.timestamp);
        const { desirable, undesirable } = extractBehaviorSelections(beh);

        // หา ST-5 ที่อ้างอิงกับรอบประเมินพฤติกรรมนี้
        let linkedSt5: any = null;
        let linkedSt5RoundNum: number | null = null;
        if (beh.st5RoundId) {
          const foundIdx = userSt5.findIndex((s: any) => s.id === beh.st5RoundId);
          if (foundIdx !== -1) {
            linkedSt5 = userSt5[foundIdx];
            linkedSt5RoundNum = foundIdx + 1;
          }
        }
        if (!linkedSt5 && userSt5.length > 0) {
          const priorSt5 = userSt5.filter((s: any) => getSafeTimestamp(s.timestamp) <= bTs + 86400000);
          if (priorSt5.length > 0) {
            linkedSt5 = priorSt5[priorSt5.length - 1];
            linkedSt5RoundNum = userSt5.indexOf(linkedSt5) + 1;
          } else {
            linkedSt5 = userSt5[userSt5.length - 1];
            linkedSt5RoundNum = userSt5.length;
          }
        }
        const linkedSt5Score = linkedSt5 ? (parseInt(linkedSt5.score) || 0) : null;
        const linkedSt5Status = linkedSt5Score !== null ? calculateST5(linkedSt5Score) : null;

        behaviorRecords.push({
          id: beh.id || `${student.id}-beh-${bRoundNum}-${bIdx}`,
          student,
          roundNumber: bRoundNum,
          totalRounds: totalBehaviorRounds,
          isFirst: bIdx === 0,
          isLatest: bIdx === totalBehaviorRounds - 1,
          timestamp: bTs,
          desirable,
          undesirable,
          desCount: desirable.length,
          undCount: undesirable.length,
          netBalance: desirable.length - undesirable.length,
          linkedSt5Score,
          linkedSt5Status,
          linkedSt5RoundNum,
          latestScore,
          latestStatus
        });
      });

      // สร้างชุดข้อมูลเปรียบเทียบ Pre vs Post สำหรับคนที่มีการประเมิน 2 ครั้งขึ้นไป
      if (totalRounds >= 2) {
        const preTest = userSt5[0];
        const postTest = userSt5[totalRounds - 1];
        const preScore = parseInt(preTest.score) || 0;
        const postScore = parseInt(postTest.score) || 0;
        const diff = postScore - preScore;

        if (diff < 0) countImproved++;

        comparisons.push({
          id: `comp-${student.id}`,
          student,
          totalRounds,
          preScore,
          postScore,
          diff,
          preDate: getSafeTimestamp(preTest.timestamp),
          postDate: getSafeTimestamp(postTest.timestamp),
          interventions: positiveBehaviors.length,
          totalBehaviorCount: userBehaviors.length,
          preStatus: calculateST5(preScore),
          postStatus: calculateST5(postScore),
          latestScore: postScore,
          latestStatus: calculateST5(postScore)
        });
      }

      // แจกแจงรายการติดตามแต่ละรอบ (Round-by-Round Record)
      userSt5.forEach((st5, idx) => {
        const roundNumber = idx + 1;
        const isFirst = idx === 0;
        const isLatest = idx === totalRounds - 1;
        const currentScore = parseInt(st5.score) || 0;
        const status = calculateST5(currentScore);

        const prevSt5 = idx > 0 ? userSt5[idx - 1] : null;
        const prevScore = prevSt5 ? (parseInt(prevSt5.score) || 0) : null;
        const diffFromPrev = prevScore !== null ? currentScore - prevScore : null;

        // ดึงการประเมินพฤติกรรมที่สัมพันธ์กับรอบนี้
        const st5Ts = getSafeTimestamp(st5.timestamp);
        const prevTs = prevSt5 ? getSafeTimestamp(prevSt5.timestamp) : 0;
        const linkedBehaviors = userBehaviors.filter(b => {
          if (b.st5RoundId && b.st5RoundId === st5.id) return true;
          const bTs = getSafeTimestamp(b.timestamp);
          if (prevSt5) return bTs >= prevTs && bTs <= st5Ts + 3600000;
          return bTs <= st5Ts + 3600000;
        });

        const desirableList: string[] = [];
        const undesirableList: string[] = [];
        linkedBehaviors.forEach(b => {
          const { desirable, undesirable } = extractBehaviorSelections(b);
          desirableList.push(...desirable);
          undesirableList.push(...undesirable);
        });

        rounds.push({
          id: `${student.id}-r${roundNumber}-${st5.id || idx}`,
          student,
          roundNumber,
          totalRounds,
          isFirst,
          isLatest,
          timestamp: st5Ts,
          score: currentScore,
          status,
          latestScore,
          latestStatus,
          prevScore,
          diffFromPrev,
          positiveCount: linkedBehaviors.length,
          desirableItemsCount: desirableList.length,
          undesirableItemsCount: undesirableList.length,
          desirableList,
          undesirableList,
          suggestion: st5.suggestion || ''
        });
      });
    });

    // เรียงประวัติการประเมินพฤติกรรมจากล่าสุด -> เก่าสุด
    behaviorRecords.sort((a, b) => b.timestamp - a.timestamp);

    const retentionRate = countR1 > 0 ? Math.round((countR2 / countR1) * 100) : 0;
    const successRate = countR2 > 0 ? Math.round((countImproved / countR2) * 100) : 0;

    return {
      allRoundsData: rounds,
      comparisonData: comparisons,
      behaviorHistoryData: behaviorRecords,
      summaryStats: {
        totalStudents: targetStudents.length,
        countR1,
        countR2,
        countR3Plus,
        countImproved,
        retentionRate,
        successRate,
        latestRiskCounts,
        totalBehaviorRecords: behaviorRecords.length
      }
    };
  }, [students, st5Data, behaviorData, selectedAffiliation]);

  // คำนวณสรุปสุขภาพจิต (ST-5) แยกตามระดับสี และจำแนกตามครั้งที่ประเมิน (สำหรับทำรายงานกิจกรรม)
  const mentalSummaryByRound = useMemo(() => {
    const maxRoundFound = allRoundsData.reduce((max, r) => Math.max(max, r.roundNumber || 0), 0);
    const availableRounds: { value: string; label: string; shortLabel: string; count: number }[] = [];

    const latestItems = allRoundsData.filter(r => r.isLatest);
    availableRounds.push({
      value: 'latest',
      label: `ครั้งล่าสุดของแต่ละคน (${latestItems.length} คน)`,
      shortLabel: 'ครั้งล่าสุด',
      count: latestItems.length
    });

    for (let r = 1; r <= maxRoundFound; r++) {
      const roundItems = allRoundsData.filter(item => item.roundNumber === r);
      availableRounds.push({
        value: String(r),
        label: `ประเมิน ST-5 ครั้งที่ ${r}${r === 1 ? ' (แรกเริ่ม)' : ''} (${roundItems.length} คน)`,
        shortLabel: `ครั้งที่ ${r}`,
        count: roundItems.length
      });
    }

    const activeRecords =
      mentalSummaryRound === 'latest'
        ? latestItems
        : allRoundsData.filter(item => String(item.roundNumber) === mentalSummaryRound);

    const groups: Record<'Low' | 'Medium' | 'High' | 'Severe', any[]> = {
      Low: [],
      Medium: [],
      High: [],
      Severe: []
    };

    activeRecords.forEach(rec => {
      const risk = rec.status?.risk as 'Low' | 'Medium' | 'High' | 'Severe';
      if (risk && groups[risk]) {
        groups[risk].push(rec);
      }
    });

    const total = activeRecords.length;
    const roundTitle =
      mentalSummaryRound === 'latest'
        ? 'ครั้งล่าสุดของแต่ละคน'
        : `ประเมิน ST-5 ครั้งที่ ${mentalSummaryRound}`;

    return {
      maxRoundFound,
      availableRounds,
      total,
      roundTitle,
      groups
    };
  }, [allRoundsData, mentalSummaryRound]);

  // ป้องกันกรณีเปลี่ยนสังกัดแล้วรอบที่เลือกไม่มีข้อมูล ให้รีเซ็ตกลับมาเป็น 'latest'
  useEffect(() => {
    if (
      mentalSummaryRound !== 'latest' &&
      !mentalSummaryByRound.availableRounds.some(r => r.value === mentalSummaryRound)
    ) {
      setMentalSummaryRound('latest');
    }
  }, [mentalSummaryByRound.availableRounds, mentalSummaryRound]);

  const handleCopyMentalSummary = () => {
    const { total, roundTitle, groups } = mentalSummaryByRound;
    const pct = (n: number) => (total > 0 ? ((n / total) * 100).toFixed(1) : '0.0');
    const affLabel = selectedAffiliation && selectedAffiliation !== 'all' ? ` (${selectedAffiliation})` : '';
    const text = [
      `สรุปผลคัดกรองสุขภาพจิต (ST-5) - ${roundTitle}${affLabel}`,
      `จำนวนผู้เข้ารับการประเมินทั้งหมด: ${total} คน`,
      `• สีเขียว (เครียดน้อย/ปกติ 0-4 คะแนน): ${groups.Low.length} คน (${pct(groups.Low.length)}%)`,
      `• สีเหลือง (เครียดปานกลาง 5-7 คะแนน): ${groups.Medium.length} คน (${pct(groups.Medium.length)}%)`,
      `• สีส้ม (เครียดมาก 8-9 คะแนน): ${groups.High.length} คน (${pct(groups.High.length)}%)`,
      `• สีแดง (เครียดมากที่สุด 10-15 คะแนน): ${groups.Severe.length} คน (${pct(groups.Severe.length)}%)`
    ].join('\n');

    if (navigator?.clipboard?.writeText) {
      navigator.clipboard.writeText(text).then(() => {
        setCopiedSummary(true);
        setTimeout(() => setCopiedSummary(false), 2200);
      }).catch(() => {});
    }
  };

  // ฟังก์ชันช่วยเหลือสำหรับตรวจสอบ Risk จาก calculateST5 (รองรับการแปลง Low, Medium, High, Severe)
  const isMatchingRisk = (riskField: string, filterVal: string) => {
    if (filterVal === 'all') return true;
    if (filterVal === 'Low') return riskField === 'Low';
    if (filterVal === 'Medium') return riskField === 'Medium' || riskField === 'Mild';
    if (filterVal === 'High') return riskField === 'High' || riskField === 'Moderate';
    if (filterVal === 'Severe') return riskField === 'Severe';
    return riskField === filterVal;
  };

  // 2. ฟิลเตอร์ข้อมูลในโหมดแจกแจงรอบ (Rounds Tab)
  const filteredRounds = useMemo(() => {
    return allRoundsData.filter(item => {
      // ค้นหาชื่อ รหัส หรือสังกัด
      if (searchQuery.trim()) {
        const q = searchQuery.toLowerCase().trim();
        const matchName = (item.student?.name && String(item.student.name).toLowerCase().includes(q)) || (item.student?.rawName && String(item.student.rawName).toLowerCase().includes(q));
        const matchId = item.student?.id && String(item.student.id).toLowerCase().includes(q);
        const matchStudentId = item.student?.studentId && String(item.student.studentId).toLowerCase().includes(q);
        const matchAff = item.student?.affiliation && String(item.student.affiliation).toLowerCase().includes(q);
        if (!matchName && !matchId && !matchStudentId && !matchAff) return false;
      }

      // กรองสังกัด
      if (selectedAffiliation && selectedAffiliation !== 'all') {
        if (!matchAffiliation(item.student?.affiliation, selectedAffiliation)) return false;
      }

      // กรองรอบการติดตาม
      if (selectedRound === 'latest') {
        if (!item.isLatest) return false;
      } else if (selectedRound === '1') {
        if (item.roundNumber !== 1) return false;
      } else if (selectedRound === '2') {
        if (item.roundNumber !== 2) return false;
      } else if (selectedRound === '3') {
        if (item.roundNumber !== 3) return false;
      } else if (selectedRound === '4+') {
        if (item.roundNumber < 4) return false;
      }

      // กรองผลลัพธ์ / การเปลี่ยนแปลง
      if (selectedTrend === 'improved') {
        if (item.diffFromPrev === null || item.diffFromPrev >= 0) return false;
      } else if (selectedTrend === 'stable') {
        if (item.diffFromPrev === null || item.diffFromPrev !== 0) return false;
      } else if (selectedTrend === 'worsened') {
        if (item.diffFromPrev === null || item.diffFromPrev <= 0) return false;
      }

      // กรองตามระดับความเครียด ST-5 ล่าสุดของนักเรียน (Latest ST-5 Stress Level: Low, Medium, High, Severe)
      if (selectedRisk !== 'all') {
        const studentLatestRisk = item.latestStatus?.risk || item.status?.risk;
        if (!isMatchingRisk(studentLatestRisk, selectedRisk)) return false;
      }

      return true;
    });
  }, [allRoundsData, searchQuery, selectedAffiliation, selectedRound, selectedTrend, selectedRisk]);

  // 3. ฟิลเตอร์ข้อมูลในโหมดเปรียบเทียบ (Comparison Tab)
  const filteredComparisons = useMemo(() => {
    return comparisonData.filter(item => {
      // ค้นหาชื่อ รหัส หรือสังกัด
      if (searchQuery.trim()) {
        const q = searchQuery.toLowerCase().trim();
        const matchName = (item.student?.name && String(item.student.name).toLowerCase().includes(q)) || (item.student?.rawName && String(item.student.rawName).toLowerCase().includes(q));
        const matchId = item.student?.id && String(item.student.id).toLowerCase().includes(q);
        const matchStudentId = item.student?.studentId && String(item.student.studentId).toLowerCase().includes(q);
        const matchAff = item.student?.affiliation && String(item.student.affiliation).toLowerCase().includes(q);
        if (!matchName && !matchId && !matchStudentId && !matchAff) return false;
      }

      // กรองสังกัด
      if (selectedAffiliation && selectedAffiliation !== 'all') {
        if (!matchAffiliation(item.student?.affiliation, selectedAffiliation)) return false;
      }

      // กรองแนวโน้มผลสัมฤทธิ์
      if (selectedTrend === 'improved') {
        if (item.diff >= 0) return false;
      } else if (selectedTrend === 'stable') {
        if (item.diff !== 0) return false;
      } else if (selectedTrend === 'worsened') {
        if (item.diff <= 0) return false;
      }

      // กรองตามจำนวนรอบที่ติดตาม
      if (selectedRound === '2') {
        if (item.totalRounds !== 2) return false;
      } else if (selectedRound === '3') {
        if (item.totalRounds !== 3) return false;
      } else if (selectedRound === '4+') {
        if (item.totalRounds < 4) return false;
      }

      // กรองระดับความเสี่ยง ST-5 รอบล่าสุด (Latest ST-5 Stress Level: Low, Medium, High, Severe)
      if (selectedRisk !== 'all') {
        const studentLatestRisk = item.latestStatus?.risk || item.postStatus?.risk;
        if (!isMatchingRisk(studentLatestRisk, selectedRisk)) return false;
      }

      return true;
    });
  }, [comparisonData, searchQuery, selectedAffiliation, selectedTrend, selectedRound, selectedRisk]);

  // 4. ฟิลเตอร์ข้อมูลในโหมดประวัติการประเมินพฤติกรรม (Behaviors Tab)
  const filteredBehaviors = useMemo(() => {
    return behaviorHistoryData.filter(item => {
      if (searchQuery.trim()) {
        const q = searchQuery.toLowerCase().trim();
        const matchName = (item.student?.name && String(item.student.name).toLowerCase().includes(q)) || (item.student?.rawName && String(item.student.rawName).toLowerCase().includes(q));
        const matchId = item.student?.id && String(item.student.id).toLowerCase().includes(q);
        const matchAff = item.student?.affiliation && String(item.student.affiliation).toLowerCase().includes(q);
        const matchBehText = [...item.desirable, ...item.undesirable].some((b: string) => String(b).toLowerCase().includes(q));
        if (!matchName && !matchId && !matchAff && !matchBehText) return false;
      }

      if (selectedAffiliation && selectedAffiliation !== 'all') {
        if (!matchAffiliation(item.student?.affiliation, selectedAffiliation)) return false;
      }

      // กรองตามครั้งที่ประเมินพฤติกรรม
      if (selectedRound === 'latest') {
        if (!item.isLatest) return false;
      } else if (selectedRound === '1') {
        if (item.roundNumber !== 1) return false;
      } else if (selectedRound === '2') {
        if (item.roundNumber !== 2) return false;
      } else if (selectedRound === '3') {
        if (item.roundNumber !== 3) return false;
      } else if (selectedRound === '4+') {
        if (item.roundNumber < 4) return false;
      }

      // กรองตามประเภทพฤติกรรม (ใช้ selectedTrend ร่วมด้วยอย่างยืดหยุ่น)
      if (selectedTrend === 'improved' || selectedTrend === 'has_positive') {
        if (item.desCount === 0) return false;
      } else if (selectedTrend === 'worsened' || selectedTrend === 'has_negative') {
        if (item.undCount === 0) return false;
      } else if (selectedTrend === 'stable' || selectedTrend === 'positive_only') {
        if (item.desCount === 0 || item.undCount > 0) return false;
      }

      // กรองตามระดับความเครียด ST-5 ล่าสุด หรือ ST-5 ที่อ้างอิง
      if (selectedRisk !== 'all') {
        const studentLatestRisk = item.latestStatus?.risk || item.linkedSt5Status?.risk;
        if (!isMatchingRisk(studentLatestRisk, selectedRisk)) return false;
      }

      return true;
    });
  }, [behaviorHistoryData, searchQuery, selectedAffiliation, selectedRound, selectedTrend, selectedRisk]);

  // คำนวณชุดข้อมูลสำหรับแสดงผลในหน้าปัจจุบัน (Pagination Slice)
  const activeList = activeTab === 'rounds' ? filteredRounds : activeTab === 'comparison' ? filteredComparisons : filteredBehaviors;
  const totalCount = activeList.length;
  const totalPages = Math.max(1, Math.ceil(totalCount / pageSize));
  const safeCurrentPage = Math.min(Math.max(1, currentPage), totalPages);

  const paginatedList = useMemo(() => {
    if (pageSize >= 9999) return activeList;
    const startIndex = (safeCurrentPage - 1) * pageSize;
    return activeList.slice(startIndex, startIndex + pageSize);
  }, [activeList, safeCurrentPage, pageSize]);

  // ฟังก์ชันล้างตัวกรองทั้งหมด
  const handleClearFilters = () => {
    setSelectedRound('all');
    setSelectedTrend('all');
    setSelectedRisk('all');
    setSearchQuery('');
    setCurrentPage(1);
  };

  const isFilterActive = selectedRound !== 'all' || selectedTrend !== 'all' || selectedRisk !== 'all' || searchQuery.trim() !== '';

  return (
    <div className="space-y-5">
      {/* Popup Modal แสดงแผนพัฒนาพฤติกรรมเมื่อกดดูจากตาราง */}
      {viewingBehaviorSelections && (
        <BehaviorResultSummary
          selections={viewingBehaviorSelections}
          onSummaryClose={() => setViewingBehaviorSelections(null)}
        />
      )}

      {/* 🟢 หัวข้อและแถบเลือกสังกัด + ตัวกรองระดับความเครียด ST-5 ล่าสุด (สำหรับ SuperAdmin / Admin) */}
      <div className="flex flex-col xl:flex-row xl:items-center justify-between gap-4 bg-white p-5 md:p-6 rounded-[2rem] shadow-sm border border-slate-100">
        <div className="flex items-start sm:items-center gap-3.5 min-w-0 flex-1">
          <div className="w-12 h-12 rounded-2xl bg-gradient-to-br from-purple-500 to-indigo-600 text-white flex items-center justify-center shadow-md shadow-purple-500/20 shrink-0">
            <History size={24} />
          </div>
          <div className="min-w-0 flex-1">
            <h2 className="text-lg md:text-xl font-black text-slate-800 leading-snug">{title}</h2>
            <p className="text-xs text-slate-500 font-medium mt-0.5 leading-relaxed">{subtitle}</p>
          </div>
        </div>

        {/* ตัวเลือกกรองระดับความเครียด ST-5 ล่าสุด, ตัวเลือกสังกัด & ปุ่มซ่อนชื่อ-นามสกุล */}
        <div className="flex flex-wrap items-center gap-2.5 self-start xl:self-auto shrink-0 w-full sm:w-auto">
          <PrivacyToggleButton />

          {/* Dropdown กรองระดับความเครียด ST-5 ล่าสุด (Low, Medium, High, Severe) */}
          <div className="flex items-center gap-2 bg-purple-50/70 p-2 rounded-2xl border border-purple-100 flex-1 sm:flex-initial">
            <span className="text-xs font-bold text-purple-700 pl-1.5 shrink-0 whitespace-nowrap flex items-center gap-1">
              <HeartPulse size={14} className="text-purple-500" /> ST-5 ล่าสุด:
            </span>
            <select
              value={selectedRisk}
              onChange={(e) => setSelectedRisk(e.target.value)}
              aria-label="กรองตามระดับความเครียด ST-5 ล่าสุด"
              className="bg-white px-3 py-1.5 rounded-xl text-xs font-bold text-slate-700 border border-purple-200 outline-none focus:ring-2 focus:ring-purple-400 w-full sm:w-auto shadow-2xs cursor-pointer"
            >
              <option value="all">ทุกระดับความเครียด ({summaryStats.countR1} คน)</option>
              <option value="Low">🟢 Low - เครียดน้อย 0-4 ({summaryStats.latestRiskCounts.Low} คน)</option>
              <option value="Medium">🟡 Medium - เครียดปานกลาง 5-7 ({summaryStats.latestRiskCounts.Medium} คน)</option>
              <option value="High">🟠 High - เครียดมาก 8-9 ({summaryStats.latestRiskCounts.High} คน)</option>
              <option value="Severe">🔴 Severe - เครียดมากที่สุด 10-15 ({summaryStats.latestRiskCounts.Severe} คน)</option>
            </select>
          </div>

          {availableAffiliations && availableAffiliations.length > 0 && onAffiliationChange && (
            <div className="flex items-center gap-2 bg-slate-50 p-2 rounded-2xl border border-slate-200 flex-1 sm:flex-initial">
              <span className="text-xs font-bold text-slate-500 pl-1.5 shrink-0 whitespace-nowrap">สังกัด:</span>
              <select
                value={selectedAffiliation}
                onChange={(e) => onAffiliationChange(e.target.value)}
                className="bg-white px-3 py-1.5 rounded-xl text-xs font-bold text-slate-700 border border-slate-200 outline-none focus:ring-2 focus:ring-purple-400 w-full sm:w-auto sm:max-w-xs truncate shadow-2xs"
              >
                <option value="all">ทุกสังกัด / ทุกโรงเรียน ({students.length} คน)</option>
                {availableAffiliations.map((aff: any) => {
                  const affStr = Array.isArray(aff) ? aff.join(', ') : String(aff || '');
                  const count = students.filter(s => matchAffiliation(s.affiliation, aff)).length;
                  return (
                    <option key={affStr} value={affStr}>
                      {displayAffiliation(aff)} {count > 0 ? `(${count} คน)` : ''}
                    </option>
                  );
                })}
              </select>
            </div>
          )}
        </div>
      </div>

      {/* 🟢 การ์ดสรุปตัวชี้วัดความก้าวหน้าการติดตาม (Follow-up Funnel KPIs) */}
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-3.5">
        {/* KPI 1: ประเมินรอบแรก */}
        <div className="bg-white p-4 md:p-5 rounded-[1.75rem] shadow-sm border border-slate-100 flex flex-col justify-between gap-2.5 hover:border-indigo-200 transition-colors">
          <div className="flex items-center justify-between gap-2">
            <div className="w-10 h-10 rounded-xl bg-indigo-50 text-indigo-600 flex items-center justify-center shrink-0 border border-indigo-100">
              <Users size={20} />
            </div>
            <span className="text-[10px] font-bold text-indigo-600 bg-indigo-50/80 px-2.5 py-0.5 rounded-full border border-indigo-100 whitespace-nowrap">
              Baseline
            </span>
          </div>
          <div>
            <p className="text-xs font-bold text-slate-600 leading-snug">ประเมินแรกเริ่ม (ครั้งที่ 1)</p>
            <div className="flex items-baseline gap-1.5 mt-1">
              <span className="text-2xl md:text-3xl font-black text-slate-800">{summaryStats.countR1}</span>
              <span className="text-xs text-slate-400 font-semibold">/ {summaryStats.totalStudents} คน</span>
            </div>
            <p className="text-[11px] text-indigo-500 font-semibold mt-1">ฐานข้อมูลตั้งต้นในระบบ</p>
          </div>
        </div>

        {/* KPI 2: ติดตามครั้งที่ 2 */}
        <div className="bg-white p-4 md:p-5 rounded-[1.75rem] shadow-sm border border-slate-100 flex flex-col justify-between gap-2.5 hover:border-sky-200 transition-colors">
          <div className="flex items-center justify-between gap-2">
            <div className="w-10 h-10 rounded-xl bg-sky-50 text-sky-600 flex items-center justify-center shrink-0 border border-sky-100">
              <RefreshCw size={19} />
            </div>
            <span className="text-[11px] text-sky-700 font-black bg-sky-50 px-2.5 py-0.5 rounded-full border border-sky-200 whitespace-nowrap">
              {summaryStats.retentionRate}%
            </span>
          </div>
          <div>
            <p className="text-xs font-bold text-slate-600 leading-snug">ติดตามผล (ครั้งที่ 2)</p>
            <div className="flex items-baseline gap-1.5 mt-1">
              <span className="text-2xl md:text-3xl font-black text-slate-800">{summaryStats.countR2}</span>
              <span className="text-xs text-slate-400 font-semibold">คน</span>
            </div>
            <p className="text-[11px] text-sky-600 font-semibold mt-1">อัตราติดตามต่อเนื่องระยะ 1</p>
          </div>
        </div>

        {/* KPI 3: ติดตาม 3 ครั้งขึ้นไป */}
        <div className="bg-white p-4 md:p-5 rounded-[1.75rem] shadow-sm border border-slate-100 flex flex-col justify-between gap-2.5 hover:border-purple-200 transition-colors">
          <div className="flex items-center justify-between gap-2">
            <div className="w-10 h-10 rounded-xl bg-purple-50 text-purple-600 flex items-center justify-center shrink-0 border border-purple-100">
              <Layers size={19} />
            </div>
            <span className="text-[10px] text-purple-700 font-bold bg-purple-50 px-2.5 py-0.5 rounded-full border border-purple-200 whitespace-nowrap">
              3 ครั้งขึ้นไป
            </span>
          </div>
          <div>
            <p className="text-xs font-bold text-slate-600 leading-snug">ติดตามต่อเนื่อง (3 ครั้ง+)</p>
            <div className="flex items-baseline gap-1.5 mt-1">
              <span className="text-2xl md:text-3xl font-black text-slate-800">{summaryStats.countR3Plus}</span>
              <span className="text-xs text-slate-400 font-semibold">คน</span>
            </div>
            <p className="text-[11px] text-purple-600 font-semibold mt-1">เฝ้าระวังและพัฒนาต่อเนื่อง</p>
          </div>
        </div>

        {/* KPI 4: ผลลัพธ์พัฒนาดีขึ้น */}
        <div className="bg-white p-4 md:p-5 rounded-[1.75rem] shadow-sm border border-slate-100 flex flex-col justify-between gap-2.5 hover:border-teal-200 transition-colors">
          <div className="flex items-center justify-between gap-2">
            <div className="w-10 h-10 rounded-xl bg-teal-50 text-teal-600 flex items-center justify-center shrink-0 border border-teal-100">
              <TrendingDown size={20} />
            </div>
            <span className="text-[11px] text-teal-700 font-black bg-teal-50 px-2.5 py-0.5 rounded-full border border-teal-200 whitespace-nowrap">
              {summaryStats.successRate}%
            </span>
          </div>
          <div>
            <p className="text-xs font-bold text-slate-600 leading-snug">สุขภาพจิตดีขึ้น (สำเร็จ)</p>
            <div className="flex items-baseline gap-1.5 mt-1">
              <span className="text-2xl md:text-3xl font-black text-teal-600">{summaryStats.countImproved}</span>
              <span className="text-xs text-slate-400 font-semibold">คน</span>
            </div>
            <p className="text-[11px] text-teal-600 font-semibold mt-1">คะแนนความเครียดลดลง</p>
          </div>
        </div>
      </div>

      {/* 🎨 กล่องสรุปสุขภาพจิต (ST-5) แยกจำนวนนักเรียนตามระดับสี + ตัวกรองครั้งที่ประเมิน (สำหรับรายงานกิจกรรม) */}
      <div className="bg-white p-5 md:p-6 rounded-[2rem] shadow-sm border border-slate-100 space-y-4">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3 pb-3 border-b border-slate-100">
          <div className="flex items-start sm:items-center gap-3">
            <div className="w-10 h-10 rounded-2xl bg-gradient-to-br from-emerald-500 via-amber-400 to-rose-500 text-white flex items-center justify-center shadow-sm shrink-0">
              <HeartPulse size={20} />
            </div>
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <h3 className="text-base md:text-lg font-black text-slate-800">
                  สรุปสุขภาพจิต (ST-5) แยกตามระดับสี
                </h3>
                <span className="text-xs font-bold text-indigo-700 bg-indigo-50 px-2.5 py-0.5 rounded-full border border-indigo-200">
                  {mentalSummaryByRound.roundTitle} • รวม {mentalSummaryByRound.total} คน
                </span>
              </div>
              <p className="text-xs text-slate-500 mt-0.5">
                เลือกกรองตามครั้งที่ประเมินเพื่อดูสรุปยอดจำนวนนักเรียนแต่ละสีแบบชัดเจน สำหรับนำไปจัดทำรายงานกิจกรรม
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div className="flex items-center gap-2 bg-slate-50 p-1.5 rounded-xl border border-slate-200">
              <span className="text-xs font-bold text-slate-600 pl-2 flex items-center gap-1 whitespace-nowrap">
                <Filter size={13} className="text-indigo-500" /> ครั้งที่ประเมิน:
              </span>
              <select
                value={mentalSummaryRound}
                onChange={(e) => setMentalSummaryRound(e.target.value)}
                aria-label="กรองสรุปสุขภาพจิตแยกสีตามครั้งที่ประเมิน"
                className="bg-white px-3 py-1.5 rounded-lg text-xs font-bold text-slate-700 border border-slate-200 outline-none focus:ring-2 focus:ring-indigo-400 cursor-pointer"
              >
                {mentalSummaryByRound.availableRounds.map(opt => (
                  <option key={opt.value} value={opt.value}>{opt.label}</option>
                ))}
              </select>
            </div>

            <button
              type="button"
              onClick={handleCopyMentalSummary}
              className={`px-3.5 py-2 rounded-xl text-xs font-bold border transition flex items-center gap-1.5 cursor-pointer ${
                copiedSummary
                  ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                  : 'bg-slate-50 text-slate-700 border-slate-200 hover:bg-indigo-50 hover:text-indigo-700 hover:border-indigo-200'
              }`}
              title="คัดลอกสรุปยอดแต่ละสีเพื่อนำไปวางในรายงานกิจกรรม"
            >
              {copiedSummary ? <Check size={14} /> : <Copy size={14} />}
              {copiedSummary ? 'คัดลอกสรุปยอดแล้ว' : 'คัดลอกสรุปยอด'}
            </button>
          </div>
        </div>

        {/* ปุ่มลัดสลับครั้งที่ประเมินอย่างรวดเร็ว */}
        {mentalSummaryByRound.availableRounds.length > 1 && (
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="text-[11px] font-bold text-slate-400 mr-1">เลือกรอบประเมิน:</span>
            {mentalSummaryByRound.availableRounds.map(opt => (
              <button
                key={`pill-${opt.value}`}
                type="button"
                onClick={() => setMentalSummaryRound(opt.value)}
                className={`px-3 py-1 rounded-full text-xs font-bold transition border cursor-pointer ${
                  mentalSummaryRound === opt.value
                    ? 'bg-indigo-600 text-white border-indigo-600 shadow-xs'
                    : 'bg-slate-50 text-slate-600 border-slate-200 hover:bg-indigo-50 hover:text-indigo-700'
                }`}
              >
                {opt.shortLabel} ({opt.count})
              </button>
            ))}
          </div>
        )}

        {/* การ์ดจำนวนตัวเลขแยก 4 สี (เขียว / เหลือง / ส้ม / แดง) */}
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
          {[
            {
              key: 'Low' as const,
              colorName: 'สีเขียว',
              levelLabel: 'เครียดน้อย (ปกติ)',
              range: '0 - 4 คะแนน',
              dot: 'bg-emerald-500',
              cardBg: 'bg-emerald-50/70 hover:bg-emerald-50 border-emerald-200',
              activeRing: 'ring-2 ring-emerald-500 bg-emerald-50',
              countText: 'text-emerald-700',
              badgeBg: 'bg-emerald-100 text-emerald-800 border-emerald-200'
            },
            {
              key: 'Medium' as const,
              colorName: 'สีเหลือง',
              levelLabel: 'เครียดปานกลาง',
              range: '5 - 7 คะแนน',
              dot: 'bg-amber-400',
              cardBg: 'bg-amber-50/70 hover:bg-amber-50 border-amber-200',
              activeRing: 'ring-2 ring-amber-400 bg-amber-50',
              countText: 'text-amber-700',
              badgeBg: 'bg-amber-100 text-amber-800 border-amber-200'
            },
            {
              key: 'High' as const,
              colorName: 'สีส้ม',
              levelLabel: 'เครียดมาก / สูง',
              range: '8 - 9 คะแนน',
              dot: 'bg-orange-500',
              cardBg: 'bg-orange-50/70 hover:bg-orange-50 border-orange-200',
              activeRing: 'ring-2 ring-orange-500 bg-orange-50',
              countText: 'text-orange-700',
              badgeBg: 'bg-orange-100 text-orange-800 border-orange-200'
            },
            {
              key: 'Severe' as const,
              colorName: 'สีแดง',
              levelLabel: 'เครียดมากที่สุด',
              range: '10 - 15 คะแนน',
              dot: 'bg-rose-600',
              cardBg: 'bg-rose-50/70 hover:bg-rose-50 border-rose-200',
              activeRing: 'ring-2 ring-rose-500 bg-rose-50',
              countText: 'text-rose-700',
              badgeBg: 'bg-rose-100 text-rose-800 border-rose-200'
            }
          ].map(item => {
            const list = mentalSummaryByRound.groups[item.key];
            const count = list.length;
            const pct = mentalSummaryByRound.total > 0 ? ((count / mentalSummaryByRound.total) * 100).toFixed(1) : '0.0';
            const isExpanded = expandedColorGroup === item.key;

            return (
              <button
                key={item.key}
                type="button"
                onClick={() => setExpandedColorGroup(isExpanded ? null : item.key)}
                className={`text-left p-4 rounded-2xl border transition-all cursor-pointer flex flex-col justify-between gap-2 ${
                  isExpanded ? item.activeRing : item.cardBg
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="inline-flex items-center gap-1.5 text-xs font-black text-slate-700">
                    <span className={`w-3 h-3 rounded-full ${item.dot} shadow-2xs shrink-0`} />
                    {item.colorName}
                  </span>
                  <span className={`text-[11px] font-black px-2 py-0.5 rounded-full border ${item.badgeBg}`}>
                    {pct}%
                  </span>
                </div>
                <div>
                  <div className="flex items-baseline gap-1.5">
                    <span className={`text-3xl font-black leading-none ${item.countText}`}>{count}</span>
                    <span className="text-xs font-bold text-slate-500">คน</span>
                  </div>
                  <p className="text-xs font-bold text-slate-700 mt-1.5">{item.levelLabel}</p>
                  <div className="flex items-center justify-between mt-0.5">
                    <span className="text-[10px] font-medium text-slate-500">{item.range}</span>
                    {count > 0 && (
                      <span className="text-[10px] font-bold text-slate-500 underline decoration-dotted">
                        {isExpanded ? 'ซ่อนรายชื่อ' : 'ดูรายชื่อ'}
                      </span>
                    )}
                  </div>
                </div>
              </button>
            );
          })}
        </div>

        {/* แถบสัดส่วนสีรวม (Stacked Color Bar) */}
        {mentalSummaryByRound.total > 0 && (
          <div className="space-y-1.5">
            <div className="h-3.5 w-full rounded-full overflow-hidden bg-slate-100 flex shadow-inner">
              {[
                { key: 'Low' as const, color: 'bg-emerald-500', label: 'สีเขียว (เครียดน้อย)' },
                { key: 'Medium' as const, color: 'bg-amber-400', label: 'สีเหลือง (เครียดปานกลาง)' },
                { key: 'High' as const, color: 'bg-orange-500', label: 'สีส้ม (เครียดมาก)' },
                { key: 'Severe' as const, color: 'bg-rose-600', label: 'สีแดง (เครียดมากที่สุด)' }
              ].map(seg => {
                const count = mentalSummaryByRound.groups[seg.key].length;
                const widthPct = (count / mentalSummaryByRound.total) * 100;
                if (widthPct <= 0) return null;
                return (
                  <div
                    key={seg.key}
                    style={{ width: `${widthPct}%` }}
                    className={`${seg.color} h-full transition-all duration-500`}
                    title={`${seg.label}: ${count} คน (${widthPct.toFixed(1)}%)`}
                  />
                );
              })}
            </div>
            <div className="flex flex-wrap items-center justify-between text-[11px] text-slate-500 font-medium gap-2">
              <span>
                สรุปยอด ({mentalSummaryByRound.roundTitle}): เขียว <strong className="text-emerald-700">{mentalSummaryByRound.groups.Low.length}</strong> • เหลือง <strong className="text-amber-700">{mentalSummaryByRound.groups.Medium.length}</strong> • ส้ม <strong className="text-orange-700">{mentalSummaryByRound.groups.High.length}</strong> • แดง <strong className="text-rose-700">{mentalSummaryByRound.groups.Severe.length}</strong> (รวม <strong>{mentalSummaryByRound.total}</strong> คน)
              </span>
              <span className="text-[10px] text-slate-400">คลิกที่การ์ดสีเพื่อดูรายชื่อนักเรียนในกลุ่มนั้น</span>
            </div>
          </div>
        )}

        {/* รายชื่อนักเรียนแบบขยายเมื่อคลิกที่การ์ดสีใดสีหนึ่ง */}
        {expandedColorGroup && (
          <div className="bg-slate-50 rounded-2xl p-4 border border-slate-200 animate-in fade-in duration-200">
            <div className="flex items-center justify-between gap-2 mb-3">
              <p className="text-xs font-black text-slate-700">
                รายชื่อนักเรียนกลุ่ม{' '}
                {expandedColorGroup === 'Low' ? '🟢 สีเขียว (เครียดน้อย)' : expandedColorGroup === 'Medium' ? '🟡 สีเหลือง (เครียดปานกลาง)' : expandedColorGroup === 'High' ? '🟠 สีส้ม (เครียดมาก)' : '🔴 สีแดง (เครียดมากที่สุด)'}
                {' '}— {mentalSummaryByRound.roundTitle} ({mentalSummaryByRound.groups[expandedColorGroup as 'Low' | 'Medium' | 'High' | 'Severe'].length} คน)
              </p>
              <button
                type="button"
                onClick={() => setExpandedColorGroup(null)}
                className="text-xs font-bold text-slate-500 hover:text-rose-600 flex items-center gap-1 cursor-pointer"
              >
                <X size={14} /> ปิด
              </button>
            </div>
            {mentalSummaryByRound.groups[expandedColorGroup as 'Low' | 'Medium' | 'High' | 'Severe'].length === 0 ? (
              <p className="text-xs text-slate-400 text-center py-3">ไม่มีนักเรียนในกลุ่มสีนี้สำหรับรอบที่เลือก</p>
            ) : (
              <div className="flex flex-wrap gap-2 max-h-48 overflow-y-auto custom-scrollbar pr-1">
                {mentalSummaryByRound.groups[expandedColorGroup as 'Low' | 'Medium' | 'High' | 'Severe'].map((rec: any, idx: number) => (
                  <button
                    key={`exp-${rec.id}-${idx}`}
                    type="button"
                    onClick={() => onSelectStudent && onSelectStudent(rec.student.id)}
                    className="bg-white hover:bg-indigo-50 border border-slate-200 hover:border-indigo-300 px-3 py-1.5 rounded-xl text-xs font-bold text-slate-700 flex items-center gap-2 shadow-2xs transition cursor-pointer"
                  >
                    <span>{idx + 1}. {rec.student.name}</span>
                    <span className="text-[10px] font-black px-1.5 py-0.5 rounded-md bg-slate-100 text-slate-600">
                      {rec.score} คะแนน
                    </span>
                    <span className="text-[10px] font-medium text-slate-400">
                      (ครั้งที่ {rec.roundNumber})
                    </span>
                  </button>
                ))}
              </div>
            )}
          </div>
        )}
      </div>

      {/* 🟢 แถบสลับมุมมอง (Tabs) และกล่องเครื่องมือฟิลเตอร์ (Toolbar) */}
      <div className="bg-white p-5 md:p-6 rounded-[2rem] shadow-sm border border-slate-100 space-y-4">
        {/* แถบสลับ Tab และตัวแสดงจำนวนผลลัพธ์ */}
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 pb-4">
          <div className="flex flex-wrap items-center gap-1.5 bg-slate-100 p-1 rounded-2xl">
            <button
              onClick={() => setActiveTab('rounds')}
              className={`px-3.5 py-2 rounded-xl text-xs font-bold transition-all flex items-center gap-1.5 ${
                activeTab === 'rounds'
                  ? 'bg-white text-purple-700 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <Calendar size={15} />
              จำแนกตามรายการติดตามครั้งที่ ({allRoundsData.length})
            </button>
            <button
              onClick={() => setActiveTab('comparison')}
              className={`px-3.5 py-2 rounded-xl text-xs font-bold transition-all flex items-center gap-1.5 ${
                activeTab === 'comparison'
                  ? 'bg-white text-purple-700 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <TrendingUp size={15} />
              เปรียบเทียบผลสัมฤทธิ์ Pre vs Post ({comparisonData.length})
            </button>
            <button
              onClick={() => setActiveTab('behaviors')}
              className={`px-3.5 py-2 rounded-xl text-xs font-bold transition-all flex items-center gap-1.5 ${
                activeTab === 'behaviors'
                  ? 'bg-emerald-600 text-white shadow-xs'
                  : 'text-emerald-700 hover:bg-emerald-50'
              }`}
            >
              <ClipboardList size={15} />
              ประวัติการประเมินพฤติกรรม ({behaviorHistoryData.length})
            </button>
          </div>

          <div className="flex items-center gap-2 ml-auto">
            <span className="text-xs font-bold text-slate-500 bg-slate-50 border border-slate-200 px-3 py-1.5 rounded-xl whitespace-nowrap">
              แสดงผล: <span className="text-purple-600 font-black">{totalCount}</span> รายการ
              {isFilterActive && (
                <span className="text-slate-400 font-normal">
                  {' '}(จาก {activeTab === 'rounds' ? allRoundsData.length : activeTab === 'comparison' ? comparisonData.length : behaviorHistoryData.length})
                </span>
              )}
            </span>
          </div>
        </div>

        {/* ตัวกรอง (Filter Controls) */}
        <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-3">
          {/* 1. ค้นหาชื่อ หรือ ID */}
          <div className="relative">
            <Search className="w-4 h-4 absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400" />
            <input
              type="text"
              placeholder={activeTab === 'behaviors' ? "ค้นหาชื่อ, รหัส, สังกัด, หัวข้อพฤติกรรม..." : "ค้นหาชื่อ, รหัสนักเรียน, สังกัด..."}
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              className="w-full pl-9 pr-8 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-xs font-medium text-slate-700 outline-none focus:ring-2 focus:ring-purple-400 focus:bg-white transition"
            />
            {searchQuery && (
              <button 
                onClick={() => setSearchQuery('')} 
                className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600"
                title="ล้างข้อความค้นหา"
              >
                <X size={14} />
              </button>
            )}
          </div>

          {/* 2. ฟิลเตอร์รอบการติดตาม */}
          <div>
            <select
              value={selectedRound}
              onChange={(e) => setSelectedRound(e.target.value)}
              className="w-full px-3 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-xs font-bold text-slate-700 outline-none focus:ring-2 focus:ring-purple-400"
            >
              {activeTab === 'rounds' ? (
                <>
                  <option value="all">🔍 ทุกรอบการติดตาม ST-5</option>
                  <option value="latest">⭐ เฉพาะรอบล่าสุดของแต่ละคน</option>
                  <option value="1">🌱 ติดตามครั้งที่ 1 (ประเมินแรกเริ่ม / Baseline)</option>
                  <option value="2">🔄 ติดตามครั้งที่ 2 (ติดตามผลระยะที่ 1)</option>
                  <option value="3">📊 ติดตามครั้งที่ 3 (ติดตามผลระยะที่ 2)</option>
                  <option value="4+">✨ ติดตามครั้งที่ 4 ขึ้นไป (ติดตามต่อเนื่อง)</option>
                </>
              ) : activeTab === 'comparison' ? (
                <>
                  <option value="all">🔍 ทุกกลุ่มที่มีการติดตาม (2 ครั้งขึ้นไป)</option>
                  <option value="2">🔄 ติดตามครบ 2 ครั้งพอดี</option>
                  <option value="3">📊 ติดตาม 3 ครั้ง</option>
                  <option value="4+">✨ ติดตาม 4 ครั้งขึ้นไป (ติดตามต่อเนื่อง)</option>
                </>
              ) : (
                <>
                  <option value="all">🔍 ประวัติประเมินพฤติกรรมทุกรอบ</option>
                  <option value="latest">⭐ เฉพาะการประเมินพฤติกรรมครั้งล่าสุด</option>
                  <option value="1">🌱 ประเมินพฤติกรรม ครั้งที่ 1</option>
                  <option value="2">🔄 ประเมินพฤติกรรม ครั้งที่ 2</option>
                  <option value="3">📊 ประเมินพฤติกรรม ครั้งที่ 3</option>
                  <option value="4+">✨ ประเมินพฤติกรรม ครั้งที่ 4 ขึ้นไป</option>
                </>
              )}
            </select>
          </div>

          {/* 3. ฟิลเตอร์แนวโน้มผลลัพธ์ หรือ ประเภทพฤติกรรม */}
          <div>
            <select
              value={selectedTrend}
              onChange={(e) => setSelectedTrend(e.target.value)}
              className="w-full px-3 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-xs font-bold text-slate-700 outline-none focus:ring-2 focus:ring-purple-400"
            >
              {activeTab === 'behaviors' ? (
                <>
                  <option value="all">📋 ทุกประเภทพฤติกรรม (บวก & ลบ)</option>
                  <option value="improved">🟢 มีพฤติกรรมเชิงบวก (พึงประสงค์)</option>
                  <option value="stable">✨ พฤติกรรมเชิงบวกล้วน (ไร้ความเสี่ยง)</option>
                  <option value="worsened">🔴 มีพฤติกรรมเชิงลบ (ต้องเฝ้าระวัง)</option>
                </>
              ) : (
                <>
                  <option value="all">📈 ทุกแนวโน้มผลลัพธ์</option>
                  <option value="improved">🟢 ความเครียดลดลง (สุขภาพจิตดีขึ้น)</option>
                  <option value="stable">⚪ คงที่ (ไม่มีการเปลี่ยนแปลง)</option>
                  <option value="worsened">🔴 ความเครียดเพิ่มขึ้น (ควรเฝ้าระวัง)</option>
                </>
              )}
            </select>
          </div>

          {/* 4. ฟิลเตอร์ระดับความเครียด ST-5 ล่าสุด (Latest ST-5 Stress Level: Low, Medium, High, Severe) */}
          <div>
            <select
              value={selectedRisk}
              onChange={(e) => setSelectedRisk(e.target.value)}
              className="w-full px-3 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-xs font-bold text-slate-700 outline-none focus:ring-2 focus:ring-purple-400"
            >
              <option value="all">🎯 ระดับความเครียด ST-5 ล่าสุด (ทั้งหมด)</option>
              <option value="Low">🟢 Low - เครียดน้อย (0-4 คะแนน) [{summaryStats.latestRiskCounts.Low} คน]</option>
              <option value="Medium">🟡 Medium - เครียดปานกลาง (5-7 คะแนน) [{summaryStats.latestRiskCounts.Medium} คน]</option>
              <option value="High">🟠 High - เครียดมาก (8-9 คะแนน) [{summaryStats.latestRiskCounts.High} คน]</option>
              <option value="Severe">🔴 Severe - เครียดมากที่สุด (10-15 คะแนน) [{summaryStats.latestRiskCounts.Severe} คน]</option>
            </select>
          </div>
        </div>

        {/* ปุ่มลัดเลือกด่วน (Quick Pills Filter) */}
        <div className="flex flex-wrap items-center gap-2 pt-1 border-t border-slate-100">
          <span className="text-[11px] font-bold text-slate-400 shrink-0">เลือกรอบด่วน:</span>
          {activeTab === 'rounds' || activeTab === 'behaviors' ? (
            [
              { id: 'all', label: 'ทุกรอบ' },
              { id: 'latest', label: 'รอบล่าสุด' },
              { id: '1', label: 'ครั้งที่ 1 (แรกเริ่ม)' },
              { id: '2', label: 'ครั้งที่ 2' },
              { id: '3', label: 'ครั้งที่ 3' },
              { id: '4+', label: 'ครั้งที่ 4+' },
            ].map(pill => (
              <button
                key={pill.id}
                onClick={() => setSelectedRound(pill.id)}
                className={`px-3 py-1 rounded-full text-xs font-bold transition whitespace-nowrap border ${
                  selectedRound === pill.id
                    ? 'bg-purple-600 text-white border-purple-600 shadow-sm'
                    : 'bg-slate-50 text-slate-600 border-slate-200 hover:bg-slate-100'
                }`}
              >
                {pill.label}
              </button>
            ))
          ) : (
            [
              { id: 'all', label: 'ทุกคนที่เปรียบเทียบได้' },
              { id: '2', label: 'ติดตาม 2 ครั้ง' },
              { id: '3', label: 'ติดตาม 3 ครั้ง' },
              { id: '4+', label: 'ติดตาม 4 ครั้งขึ้นไป' },
            ].map(pill => (
              <button
                key={pill.id}
                onClick={() => setSelectedRound(pill.id)}
                className={`px-3 py-1 rounded-full text-xs font-bold transition whitespace-nowrap border ${
                  selectedRound === pill.id
                    ? 'bg-purple-600 text-white border-purple-600 shadow-sm'
                    : 'bg-slate-50 text-slate-600 border-slate-200 hover:bg-slate-100'
                }`}
              >
                {pill.label}
              </button>
            ))
          )}

          {isFilterActive && (
            <button
              onClick={handleClearFilters}
              className="ml-auto text-xs font-bold text-rose-500 hover:text-rose-600 hover:bg-rose-50 px-3 py-1 rounded-full border border-rose-200 transition shrink-0 flex items-center gap-1"
            >
              <X size={12} /> ล้างตัวกรองทั้งหมด
            </button>
          )}
        </div>
      </div>

      {/* 🟢 ส่วนตารางแสดงข้อมูล (Data Tables) */}
      {activeTab === 'rounds' ? (
        /* TAB 1: จำแนกตามรายการติดตามครั้งที่ (Round-by-Round Breakdown) */
        <div className="bg-white rounded-[2.5rem] shadow-sm border border-slate-100 overflow-hidden">
          {totalCount > 0 ? (
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse min-w-[880px]">
                <thead className="bg-slate-50/95 backdrop-blur-xs border-b border-slate-200 text-slate-500 text-xs font-bold sticky top-0 z-10">
                  <tr>
                    <th className="p-4 pl-6 w-16 text-center">ลำดับ</th>
                    <th className="p-4">ชื่อ-สกุล / ข้อมูลผู้เรียน</th>
                    {showAffiliation && <th className="p-4">สังกัด/โรงเรียน</th>}
                    <th className="p-4 text-center">รายการติดตามครั้งที่</th>
                    <th className="p-4 text-center">คะแนน ST-5 & ระดับ</th>
                    <th className="p-4 text-center">ความเปลี่ยนแปลง (จากรอบก่อน)</th>
                    <th className="p-4 text-center">ผลประเมินพฤติกรรม (บวก / ลบ)</th>
                    <th className="p-4 pr-6 text-right">การจัดการ</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 text-sm">
                  {paginatedList.map((row: any, idx: number) => {
                    const seqNumber = (safeCurrentPage - 1) * pageSize + idx + 1;
                    return (
                      <tr key={`round-row-${row.id}-${seqNumber}`} className="hover:bg-purple-50/30 transition-colors">
                        {/* 0. ลำดับที่ในชุดข้อมูลปัจจุบัน */}
                        <td className="p-4 pl-6 text-center">
                          <span className="w-8 h-8 rounded-full bg-slate-100 text-purple-600 font-bold inline-flex items-center justify-center text-xs border border-slate-200 shadow-2xs">
                            {seqNumber}
                          </span>
                        </td>

                        {/* 1. ข้อมูลผู้เรียน */}
                        <td className="p-4">
                          <div>
                            <p className="font-bold text-slate-800">
                              {onSelectStudent ? (
                                <button
                                  onClick={() => onSelectStudent(row.student.id)}
                                  className="hover:text-purple-600 hover:underline transition text-left"
                                >
                                  {row.student.name}
                                </button>
                              ) : (
                                row.student.name
                              )}
                            </p>
                            <div className="flex items-center gap-2 mt-1">
                              <span className="text-[10px] text-slate-400 font-mono">@{row.student.id}</span>
                              <span className="text-[10px] font-bold bg-slate-100 text-slate-500 px-2 py-0.5 rounded-md">
                                ทำแล้ว {row.totalRounds} ครั้ง
                              </span>
                            </div>
                          </div>
                        </td>

                        {/* 2. สังกัด */}
                        {showAffiliation && (
                          <td className="p-4 text-xs font-medium text-slate-600">
                            {displayAffiliation(row.student.affiliation)}
                          </td>
                        )}

                        {/* 3. รายการติดตามครั้งที่ */}
                        <td className="p-4 text-center">
                          <div className="inline-flex flex-col items-center">
                            <span className={`px-3 py-1 rounded-full text-xs font-black border shadow-xs ${
                              row.roundNumber === 1
                                ? 'bg-indigo-50 text-indigo-700 border-indigo-200'
                                : row.roundNumber === 2
                                ? 'bg-sky-50 text-sky-700 border-sky-200'
                                : row.roundNumber === 3
                                ? 'bg-purple-50 text-purple-700 border-purple-200'
                                : 'bg-teal-50 text-teal-700 border-teal-200'
                            }`}>
                              ติดตามครั้งที่ {row.roundNumber}
                            </span>
                            <div className="flex items-center gap-1 mt-1 text-[11px] text-slate-400 font-medium">
                              <Calendar size={12} />
                              {row.timestamp ? new Date(row.timestamp).toLocaleDateString('th-TH', { dateStyle: 'short' }) : '-'}
                              {row.isLatest && row.totalRounds > 1 && (
                                <span className="text-[9px] font-bold bg-amber-100 text-amber-700 px-1.5 py-0.2 rounded-md ml-1">
                                  ล่าสุด
                                </span>
                              )}
                            </div>
                          </div>
                        </td>

                        {/* 4. คะแนน ST-5 & ระดับ */}
                        <td className="p-4 text-center">
                          <div className="inline-flex flex-col items-center">
                            <span className="text-base font-black text-slate-800">
                              {row.score} <span className="text-[10px] text-slate-400 font-normal">/ 15</span>
                            </span>
                            <span className={`text-[10px] font-bold px-2.5 py-0.5 rounded-full border shadow-xs mt-1 ${row.status.color}`}>
                              {row.status.level}
                            </span>
                          </div>
                        </td>

                        {/* 5. ความเปลี่ยนแปลงจากรอบก่อนหน้า */}
                        <td className="p-4 text-center">
                          {row.diffFromPrev === null ? (
                            <span className="text-xs font-semibold text-slate-400 bg-slate-100 px-2.5 py-1 rounded-lg">
                              จุดเริ่มต้น (Baseline)
                            </span>
                          ) : row.diffFromPrev < 0 ? (
                            <span className="inline-flex items-center gap-1 text-xs font-bold text-teal-600 bg-teal-50 px-2.5 py-1 rounded-lg border border-teal-100">
                              <TrendingDown size={14} /> ลดลง {Math.abs(row.diffFromPrev)} (ดีขึ้น)
                            </span>
                          ) : row.diffFromPrev > 0 ? (
                            <span className="inline-flex items-center gap-1 text-xs font-bold text-rose-600 bg-rose-50 px-2.5 py-1 rounded-lg border border-rose-100">
                              <TrendingUp size={14} /> เพิ่ม {row.diffFromPrev} (เฝ้าระวัง)
                            </span>
                          ) : (
                            <span className="inline-flex items-center gap-1 text-xs font-bold text-slate-500 bg-slate-50 px-2.5 py-1 rounded-lg border border-slate-200">
                              <Minus size={14} /> คงที่ ({row.score})
                            </span>
                          )}
                        </td>

                        {/* 6. ผลประเมินพฤติกรรม (บวก / ลบ) */}
                        <td className="p-4 text-center">
                          {row.positiveCount > 0 ? (
                            <div className="inline-flex flex-col items-center gap-1">
                              <div className="flex flex-wrap items-center justify-center gap-1">
                                {row.desirableItemsCount > 0 && (
                                  <span className="inline-flex items-center gap-1 text-[11px] font-bold text-teal-700 bg-teal-50 px-2 py-0.5 rounded-lg border border-teal-100" title={row.desirableList?.join(', ')}>
                                    <CheckCircle2 size={12} /> บวก {row.desirableItemsCount} ข้อ
                                  </span>
                                )}
                                {row.undesirableItemsCount > 0 && (
                                  <span className="inline-flex items-center gap-1 text-[11px] font-bold text-rose-700 bg-rose-50 px-2 py-0.5 rounded-lg border border-rose-100" title={row.undesirableList?.join(', ')}>
                                    <AlertCircle size={12} /> ลบ {row.undesirableItemsCount} ข้อ
                                  </span>
                                )}
                              </div>
                              {(row.desirableItemsCount > 0 || row.undesirableItemsCount > 0) && (
                                <button
                                  onClick={() => setViewingBehaviorSelections({ desirable: row.desirableList || [], undesirable: row.undesirableList || [] })}
                                  className="text-[10px] font-bold text-purple-600 hover:underline"
                                >
                                  ดูรายละเอียดพฤติกรรม ({row.positiveCount} ครั้ง)
                                </button>
                              )}
                            </div>
                          ) : (
                            <span className="text-xs text-slate-300">ยังไม่ประเมิน</span>
                          )}
                        </td>

                        {/* 7. Action */}
                        <td className="p-4 pr-6 text-right">
                          {onSelectStudent ? (
                            <button
                              onClick={() => onSelectStudent(row.student.id)}
                              className="text-xs font-bold text-purple-600 hover:text-purple-700 hover:bg-purple-50 px-3 py-1.5 rounded-xl border border-purple-200 transition inline-flex items-center gap-1"
                            >
                              ดูประวัติ <ChevronRight size={14} />
                            </button>
                          ) : (
                            <span className="text-xs text-slate-400">ครบถ้วน</span>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          ) : (
            <div className="p-12 text-center">
              <ClipboardList className="mx-auto text-slate-300 mb-3" size={48} />
              <h3 className="font-bold text-slate-700 text-base">ไม่พบข้อมูลรายการติดตามตามเงื่อนไขที่เลือก</h3>
              <p className="text-slate-400 text-xs mt-1">ลองเปลี่ยนรอบการติดตาม หรือกดปุ่ม "ล้างตัวกรองทั้งหมด" ดูนะคะ</p>
              {isFilterActive && (
                <button
                  onClick={handleClearFilters}
                  className="mt-4 px-4 py-2 bg-purple-50 text-purple-700 hover:bg-purple-100 rounded-xl text-xs font-bold transition border border-purple-200"
                >
                  ล้างตัวกรองทั้งหมด
                </button>
              )}
            </div>
          )}

          {/* แถบการแบ่งหน้า (Pagination Footer) */}
          {totalCount > 0 && (
            <div className="p-4 bg-slate-50 border-t border-slate-100 flex flex-col sm:flex-row items-center justify-between gap-3 text-xs text-slate-600">
              <div className="flex items-center gap-2">
                <span>แสดง {Math.min((safeCurrentPage - 1) * pageSize + 1, totalCount)} - {Math.min(safeCurrentPage * pageSize, totalCount)} จาก {totalCount} รายการ</span>
                <span className="text-slate-300">|</span>
                <span>จำนวนต่อหน้า:</span>
                <select
                  value={pageSize}
                  onChange={(e) => setPageSize(Number(e.target.value))}
                  className="bg-white border border-slate-200 rounded-lg px-2 py-1 font-bold text-slate-700 outline-none"
                >
                  <option value={15}>15</option>
                  <option value={25}>25</option>
                  <option value={50}>50</option>
                  <option value={100}>100</option>
                  <option value={999999}>ทั้งหมด</option>
                </select>
              </div>

              {totalPages > 1 && (
                <div className="flex items-center gap-1.5">
                  <button
                    onClick={() => setCurrentPage(1)}
                    disabled={safeCurrentPage === 1}
                    className="p-1.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-100 disabled:opacity-40 disabled:pointer-events-none transition"
                    title="หน้าแรก"
                  >
                    <ChevronsLeft size={16} />
                  </button>
                  <button
                    onClick={() => setCurrentPage(p => Math.max(1, p - 1))}
                    disabled={safeCurrentPage === 1}
                    className="p-1.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-100 disabled:opacity-40 disabled:pointer-events-none transition"
                    title="หน้าก่อนหน้า"
                  >
                    <ChevronLeft size={16} />
                  </button>
                  <span className="px-3 py-1 font-bold text-slate-700 bg-white border border-slate-200 rounded-lg">
                    หน้า {safeCurrentPage} / {totalPages}
                  </span>
                  <button
                    onClick={() => setCurrentPage(p => Math.min(totalPages, p + 1))}
                    disabled={safeCurrentPage === totalPages}
                    className="p-1.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-100 disabled:opacity-40 disabled:pointer-events-none transition"
                    title="หน้าถัดไป"
                  >
                    <ChevronRight size={16} />
                  </button>
                  <button
                    onClick={() => setCurrentPage(totalPages)}
                    disabled={safeCurrentPage === totalPages}
                    className="p-1.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-100 disabled:opacity-40 disabled:pointer-events-none transition"
                    title="หน้าสุดท้าย"
                  >
                    <ChevronsRight size={16} />
                  </button>
                </div>
              )}
            </div>
          )}
        </div>
      ) : activeTab === 'comparison' ? (
        /* TAB 2: เปรียบเทียบผลสัมฤทธิ์ก่อน-หลัง (Pre vs Post) */
        <div className="bg-white rounded-[2.5rem] shadow-sm border border-slate-100 overflow-hidden">
          {totalCount > 0 ? (
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse min-w-[880px]">
                <thead className="bg-slate-50/95 backdrop-blur-xs border-b border-slate-200 text-slate-500 text-xs font-bold sticky top-0 z-10">
                  <tr>
                    <th className="p-4 pl-6 w-16 text-center">ลำดับ</th>
                    <th className="p-4">ชื่อ-สกุล / ข้อมูลผู้เรียน</th>
                    {showAffiliation && <th className="p-4">สังกัด/โรงเรียน</th>}
                    <th className="p-4 text-center">รอบที่ติดตามทั้งหมด</th>
                    <th className="p-4 text-center">การประเมินพฤติกรรม</th>
                    <th className="p-4 text-center">ก่อนทำกิจกรรม<br/><span className="text-[10px] font-normal text-slate-400">(ST-5 ครั้งแรก)</span></th>
                    <th className="p-4 text-center">หลังทำกิจกรรม<br/><span className="text-[10px] font-normal text-slate-400">(ST-5 ล่าสุด)</span></th>
                    <th className="p-4 text-center">ผลลัพธ์ภาพรวม</th>
                    <th className="p-4 pr-6 text-right">การจัดการ</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 text-sm">
                  {paginatedList.map((row: any, idx: number) => {
                    const seqNumber = (safeCurrentPage - 1) * pageSize + idx + 1;
                    return (
                      <tr key={`comp-row-${row.id}-${seqNumber}`} className="hover:bg-purple-50/30 transition-colors">
                        {/* 0. ลำดับ */}
                        <td className="p-4 pl-6 text-center">
                          <span className="w-8 h-8 rounded-full bg-slate-100 text-purple-600 font-bold inline-flex items-center justify-center text-xs border border-slate-200 shadow-2xs">
                            {seqNumber}
                          </span>
                        </td>

                        {/* 1. ผู้เรียน */}
                        <td className="p-4 font-bold text-slate-800">
                          {onSelectStudent ? (
                            <button
                              onClick={() => onSelectStudent(row.student.id)}
                              className="hover:text-purple-600 hover:underline transition text-left"
                            >
                              {row.student.name}
                            </button>
                          ) : (
                            row.student.name
                          )}
                          <div className="flex items-center gap-2 mt-0.5">
                            <span className="text-[10px] text-slate-400 font-mono">@{row.student.id}</span>
                          </div>
                        </td>

                        {/* 2. สังกัด */}
                        {showAffiliation && (
                          <td className="p-4 text-xs font-medium text-slate-600">
                            {displayAffiliation(row.student.affiliation)}
                          </td>
                        )}

                        {/* 3. จำนวนรอบที่ติดตาม */}
                        <td className="p-4 text-center">
                          <span className="bg-purple-50 text-purple-700 px-3 py-1 rounded-full text-xs font-black border border-purple-200">
                            ติดตาม {row.totalRounds} ครั้ง
                          </span>
                        </td>

                        {/* 4. กิจกรรมเชิงบวก */}
                        <td className="p-4 text-center">
                          <span className="bg-teal-50 text-teal-600 px-2.5 py-1 rounded-lg text-xs font-bold border border-teal-100">
                            {row.totalBehaviorCount || row.interventions} ครั้ง
                          </span>
                        </td>

                        {/* 5. Pre-test */}
                        <td className="p-4 text-center">
                          <span className="font-black text-slate-700 text-base">{row.preScore}</span>
                          <div className="text-[10px] text-slate-400">{row.preStatus.level}</div>
                        </td>

                        {/* 6. Post-test */}
                        <td className="p-4 text-center">
                          <span className="font-black text-slate-800 text-base">{row.postScore}</span>
                          <div className="text-[10px] text-slate-400">{row.postStatus.level}</div>
                        </td>

                        {/* 7. ผลลัพธ์ภาพรวม */}
                        <td className="p-4 text-center">
                          {row.diff < 0 ? (
                            <span className="text-teal-600 font-bold flex items-center justify-center gap-1 text-xs bg-teal-50 px-2.5 py-1 rounded-lg border border-teal-100 w-max mx-auto shadow-2xs">
                              <TrendingDown size={14}/> ลดลง {Math.abs(row.diff)} (ดีขึ้น)
                            </span>
                          ) : row.diff > 0 ? (
                            <span className="text-rose-600 font-bold flex items-center justify-center gap-1 text-xs bg-rose-50 px-2.5 py-1 rounded-lg border border-rose-100 w-max mx-auto shadow-2xs">
                              <TrendingUp size={14}/> เพิ่ม {row.diff} (เฝ้าระวัง)
                            </span>
                          ) : (
                            <span className="text-slate-500 font-bold flex items-center justify-center gap-1 text-xs bg-slate-50 px-2.5 py-1 rounded-lg border border-slate-200 w-max mx-auto shadow-2xs">
                              <Minus size={14}/> คงที่ ({row.postScore})
                            </span>
                          )}
                        </td>

                        {/* 8. Action */}
                        <td className="p-4 pr-6 text-right">
                          {onSelectStudent ? (
                            <button
                              onClick={() => onSelectStudent(row.student.id)}
                              className="text-xs font-bold text-purple-600 hover:text-purple-700 hover:bg-purple-50 px-3 py-1.5 rounded-xl border border-purple-200 transition inline-flex items-center gap-1"
                            >
                              เจาะลึก <ChevronRight size={14} />
                            </button>
                          ) : (
                            <span className="text-xs text-slate-400">ครบถ้วน</span>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          ) : (
            <div className="p-12 text-center">
              <Activity className="mx-auto text-slate-300 mb-3" size={48} />
              <h3 className="font-bold text-slate-700 text-base">ไม่พบข้อมูลนักเรียนที่ได้รับการประเมินเปรียบเทียบตามเงื่อนไข</h3>
              <p className="text-slate-400 text-xs mt-1">ระบบจะแสดงผลเมื่อนักเรียนได้รับการติดตามประเมิน ST-5 อย่างน้อย 2 ครั้งขึ้นไป</p>
              {isFilterActive && (
                <button
                  onClick={handleClearFilters}
                  className="mt-4 px-4 py-2 bg-purple-50 text-purple-700 hover:bg-purple-100 rounded-xl text-xs font-bold transition border border-purple-200"
                >
                  ล้างตัวกรองทั้งหมด
                </button>
              )}
            </div>
          )}

          {/* แถบการแบ่งหน้า (Pagination Footer) */}
          {totalCount > 0 && (
            <div className="p-4 bg-slate-50 border-t border-slate-100 flex flex-col sm:flex-row items-center justify-between gap-3 text-xs text-slate-600">
              <div className="flex items-center gap-2">
                <span>แสดง {Math.min((safeCurrentPage - 1) * pageSize + 1, totalCount)} - {Math.min(safeCurrentPage * pageSize, totalCount)} จาก {totalCount} รายการ</span>
                <span className="text-slate-300">|</span>
                <span>จำนวนต่อหน้า:</span>
                <select
                  value={pageSize}
                  onChange={(e) => setPageSize(Number(e.target.value))}
                  className="bg-white border border-slate-200 rounded-lg px-2 py-1 font-bold text-slate-700 outline-none"
                >
                  <option value={15}>15</option>
                  <option value={25}>25</option>
                  <option value={50}>50</option>
                  <option value={100}>100</option>
                  <option value={999999}>ทั้งหมด</option>
                </select>
              </div>

              {totalPages > 1 && (
                <div className="flex items-center gap-1.5">
                  <button
                    onClick={() => setCurrentPage(1)}
                    disabled={safeCurrentPage === 1}
                    className="p-1.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-100 disabled:opacity-40 disabled:pointer-events-none transition"
                    title="หน้าแรก"
                  >
                    <ChevronsLeft size={16} />
                  </button>
                  <button
                    onClick={() => setCurrentPage(p => Math.max(1, p - 1))}
                    disabled={safeCurrentPage === 1}
                    className="p-1.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-100 disabled:opacity-40 disabled:pointer-events-none transition"
                    title="หน้าก่อนหน้า"
                  >
                    <ChevronLeft size={16} />
                  </button>
                  <span className="px-3 py-1 font-bold text-slate-700 bg-white border border-slate-200 rounded-lg">
                    หน้า {safeCurrentPage} / {totalPages}
                  </span>
                  <button
                    onClick={() => setCurrentPage(p => Math.min(totalPages, p + 1))}
                    disabled={safeCurrentPage === totalPages}
                    className="p-1.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-100 disabled:opacity-40 disabled:pointer-events-none transition"
                    title="หน้าถัดไป"
                  >
                    <ChevronRight size={16} />
                  </button>
                  <button
                    onClick={() => setCurrentPage(totalPages)}
                    disabled={safeCurrentPage === totalPages}
                    className="p-1.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-100 disabled:opacity-40 disabled:pointer-events-none transition"
                    title="หน้าสุดท้าย"
                  >
                    <ChevronsRight size={16} />
                  </button>
                </div>
              )}
            </div>
          )}
        </div>
      ) : (
        /* TAB 3: ประวัติการประเมินพฤติกรรม (Behavior Assessment History) สำหรับ Admin & Superadmin */
        <div className="bg-white rounded-[2.5rem] shadow-sm border border-slate-100 overflow-hidden">
          {totalCount > 0 ? (
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse min-w-[960px]">
                <thead className="bg-slate-50/95 backdrop-blur-xs border-b border-slate-200 text-slate-500 text-xs font-bold sticky top-0 z-10">
                  <tr>
                    <th className="p-4 pl-6 w-16 text-center">ลำดับ</th>
                    <th className="p-4">ชื่อ-สกุล / ข้อมูลผู้เรียน</th>
                    {showAffiliation && <th className="p-4">สังกัด/โรงเรียน</th>}
                    <th className="p-4 text-center">ครั้งที่ประเมิน & วัน-เวลา</th>
                    <th className="p-4">พฤติกรรมเชิงบวก (พึงประสงค์)</th>
                    <th className="p-4">พฤติกรรมเชิงลบ (เฝ้าระวัง)</th>
                    <th className="p-4 text-center">ผล ST-5 อ้างอิง</th>
                    <th className="p-4 pr-6 text-right">การจัดการ</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 text-sm">
                  {paginatedList.map((row: any, idx: number) => {
                    const seqNumber = (safeCurrentPage - 1) * pageSize + idx + 1;
                    return (
                      <tr key={`beh-row-${row.id}-${seqNumber}`} className="hover:bg-emerald-50/30 transition-colors">
                        {/* 0. ลำดับ */}
                        <td className="p-4 pl-6 text-center">
                          <span className="w-8 h-8 rounded-full bg-emerald-50 text-emerald-700 font-bold inline-flex items-center justify-center text-xs border border-emerald-200 shadow-2xs">
                            {seqNumber}
                          </span>
                        </td>

                        {/* 1. ผู้เรียน */}
                        <td className="p-4">
                          <p className="font-bold text-slate-800">
                            {onSelectStudent ? (
                              <button
                                onClick={() => onSelectStudent(row.student.id)}
                                className="hover:text-purple-600 hover:underline transition text-left"
                              >
                                {row.student.name}
                              </button>
                            ) : (
                              row.student.name
                            )}
                          </p>
                          <div className="flex items-center gap-2 mt-1">
                            <span className="text-[10px] text-slate-400 font-mono">@{row.student.id}</span>
                            <span className="text-[10px] font-bold bg-emerald-50 text-emerald-700 px-2 py-0.5 rounded-md border border-emerald-100">
                              ประเมินรวม {row.totalRounds} ครั้ง
                            </span>
                          </div>
                        </td>

                        {/* 2. สังกัด */}
                        {showAffiliation && (
                          <td className="p-4 text-xs font-medium text-slate-600">
                            {displayAffiliation(row.student.affiliation)}
                          </td>
                        )}

                        {/* 3. ครั้งที่ประเมิน & วัน-เวลา */}
                        <td className="p-4 text-center">
                          <div className="inline-flex flex-col items-center">
                            <span className="px-3 py-1 rounded-full text-xs font-black bg-emerald-50 text-emerald-700 border border-emerald-200 shadow-2xs">
                              ครั้งที่ {row.roundNumber}
                            </span>
                            <div className="flex items-center gap-1 mt-1 text-[11px] text-slate-400 font-medium">
                              <Calendar size={12} />
                              {row.timestamp ? new Date(row.timestamp).toLocaleString('th-TH', { dateStyle: 'short', timeStyle: 'short' }) : '-'}
                              {row.isLatest && row.totalRounds > 1 && (
                                <span className="text-[9px] font-bold bg-amber-100 text-amber-700 px-1.5 py-0.2 rounded-md ml-1">
                                  ล่าสุด
                                </span>
                              )}
                            </div>
                          </div>
                        </td>

                        {/* 4. พฤติกรรมเชิงบวก (พึงประสงค์) */}
                        <td className="p-4 max-w-[240px]">
                          {row.desirable.length > 0 ? (
                            <div className="space-y-1">
                              <span className="inline-flex items-center gap-1 text-[10px] font-black text-teal-700 bg-teal-50 px-2 py-0.5 rounded-md border border-teal-100">
                                <CheckCircle2 size={11} /> เชิงบวก {row.desCount} ข้อ
                              </span>
                              <div className="flex flex-wrap gap-1">
                                {row.desirable.map((item: string, i: number) => (
                                  <span key={`des-tag-${i}`} className="text-[11px] font-medium bg-teal-50/70 text-teal-800 px-2 py-0.5 rounded-lg border border-teal-200/70">
                                    {item}
                                  </span>
                                ))}
                              </div>
                            </div>
                          ) : (
                            <span className="text-xs text-slate-300 italic">- ไม่ระบุ -</span>
                          )}
                        </td>

                        {/* 5. พฤติกรรมเชิงลบ (เฝ้าระวัง) */}
                        <td className="p-4 max-w-[240px]">
                          {row.undesirable.length > 0 ? (
                            <div className="space-y-1">
                              <span className="inline-flex items-center gap-1 text-[10px] font-black text-rose-700 bg-rose-50 px-2 py-0.5 rounded-md border border-rose-100">
                                <AlertCircle size={11} /> เฝ้าระวัง {row.undCount} ข้อ
                              </span>
                              <div className="flex flex-wrap gap-1">
                                {row.undesirable.map((item: string, i: number) => (
                                  <span key={`und-tag-${i}`} className="text-[11px] font-medium bg-rose-50/70 text-rose-800 px-2 py-0.5 rounded-lg border border-rose-200/70">
                                    {item}
                                  </span>
                                ))}
                              </div>
                            </div>
                          ) : (
                            <span className="text-[11px] font-semibold text-emerald-600 bg-emerald-50/60 px-2.5 py-0.5 rounded-lg border border-emerald-100">
                              ✓ ไม่พบพฤติกรรมเสี่ยง
                            </span>
                          )}
                        </td>

                        {/* 6. ผล ST-5 อ้างอิง */}
                        <td className="p-4 text-center">
                          {row.linkedSt5Status ? (
                            <div className="inline-flex flex-col items-center">
                              <span className="text-xs font-black text-slate-700">
                                {row.linkedSt5Score} คะแนน {row.linkedSt5RoundNum ? `(ครั้งที่ ${row.linkedSt5RoundNum})` : ''}
                              </span>
                              <span className={`text-[10px] font-bold px-2.5 py-0.5 rounded-full border shadow-2xs mt-1 ${row.linkedSt5Status.color}`}>
                                {row.linkedSt5Status.level}
                              </span>
                            </div>
                          ) : (
                            <span className="text-xs text-slate-300">-</span>
                          )}
                        </td>

                        {/* 7. การจัดการ */}
                        <td className="p-4 pr-6 text-right">
                          <div className="inline-flex items-center justify-end gap-1.5">
                            <button
                              onClick={() => setViewingBehaviorSelections({ desirable: row.desirable, undesirable: row.undesirable })}
                              className="text-xs font-bold text-teal-700 hover:text-teal-800 bg-teal-50 hover:bg-teal-100 px-2.5 py-1.5 rounded-xl border border-teal-200 transition whitespace-nowrap"
                            >
                              แผนพัฒนา
                            </button>
                            {onSelectStudent && (
                              <button
                                onClick={() => onSelectStudent(row.student.id)}
                                className="text-xs font-bold text-purple-600 hover:text-purple-700 hover:bg-purple-50 px-2.5 py-1.5 rounded-xl border border-purple-200 transition inline-flex items-center gap-0.5 whitespace-nowrap"
                              >
                                ดูประวัติ <ChevronRight size={14} />
                              </button>
                            )}
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          ) : (
            <div className="p-12 text-center">
              <ClipboardList className="mx-auto text-slate-300 mb-3" size={48} />
              <h3 className="font-bold text-slate-700 text-base">ยังไม่มีประวัติการประเมินพฤติกรรมตามเงื่อนไขที่เลือก</h3>
              <p className="text-slate-400 text-xs mt-1">สามารถคลิกที่รายชื่อผู้เรียนเพื่อบันทึกหรือดูผลการประเมินพฤติกรรมรายบุคคลได้ค่ะ</p>
              {isFilterActive && (
                <button
                  onClick={handleClearFilters}
                  className="mt-4 px-4 py-2 bg-purple-50 text-purple-700 hover:bg-purple-100 rounded-xl text-xs font-bold transition border border-purple-200"
                >
                  ล้างตัวกรองทั้งหมด
                </button>
              )}
            </div>
          )}

          {/* แถบการแบ่งหน้า (Pagination Footer) */}
          {totalCount > 0 && (
            <div className="p-4 bg-slate-50 border-t border-slate-100 flex flex-col sm:flex-row items-center justify-between gap-3 text-xs text-slate-600">
              <div className="flex items-center gap-2">
                <span>แสดง {Math.min((safeCurrentPage - 1) * pageSize + 1, totalCount)} - {Math.min(safeCurrentPage * pageSize, totalCount)} จาก {totalCount} รายการ</span>
                <span className="text-slate-300">|</span>
                <span>จำนวนต่อหน้า:</span>
                <select
                  value={pageSize}
                  onChange={(e) => setPageSize(Number(e.target.value))}
                  className="bg-white border border-slate-200 rounded-lg px-2 py-1 font-bold text-slate-700 outline-none"
                >
                  <option value={15}>15</option>
                  <option value={25}>25</option>
                  <option value={50}>50</option>
                  <option value={100}>100</option>
                  <option value={999999}>ทั้งหมด</option>
                </select>
              </div>

              {totalPages > 1 && (
                <div className="flex items-center gap-1.5">
                  <button
                    onClick={() => setCurrentPage(1)}
                    disabled={safeCurrentPage === 1}
                    className="p-1.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-100 disabled:opacity-40 disabled:pointer-events-none transition"
                    title="หน้าแรก"
                  >
                    <ChevronsLeft size={16} />
                  </button>
                  <button
                    onClick={() => setCurrentPage(p => Math.max(1, p - 1))}
                    disabled={safeCurrentPage === 1}
                    className="p-1.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-100 disabled:opacity-40 disabled:pointer-events-none transition"
                    title="หน้าก่อนหน้า"
                  >
                    <ChevronLeft size={16} />
                  </button>
                  <span className="px-3 py-1 font-bold text-slate-700 bg-white border border-slate-200 rounded-lg">
                    หน้า {safeCurrentPage} / {totalPages}
                  </span>
                  <button
                    onClick={() => setCurrentPage(p => Math.min(totalPages, p + 1))}
                    disabled={safeCurrentPage === totalPages}
                    className="p-1.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-100 disabled:opacity-40 disabled:pointer-events-none transition"
                    title="หน้าถัดไป"
                  >
                    <ChevronRight size={16} />
                  </button>
                  <button
                    onClick={() => setCurrentPage(totalPages)}
                    disabled={safeCurrentPage === totalPages}
                    className="p-1.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-100 disabled:opacity-40 disabled:pointer-events-none transition"
                    title="หน้าสุดท้าย"
                  >
                    <ChevronsRight size={16} />
                  </button>
                </div>
              )}
            </div>
          )}
        </div>
      )}
    </div>
  );
}

// ==========================================
// ADMIN DASHBOARD
// ==========================================
function AdminDashboard({ users, st5Data, behaviorData, profile, triggerAlert, triggerConfirm, triggerDownloadConsentPdf }) {
  const [selectedUserId, setSelectedUserId] = useState(null);
  const [searchQuery, setSearchQuery] = useState('');
  const [roundFilter, setRoundFilter] = useState('all'); // 'all', '1', '2', '3+', '0', 'has_beh'
  
  // กรองผู้ใช้งานในสังกัด และจัดเรียงตามชื่อ ก-ฮ
  const students = users
    .filter(u => ['student', 'community', 'teacher'].includes(u.accountType) && u.affiliation === profile.affiliation)
    .sort((a, b) => String(a.rawName || a.name || '').localeCompare(String(b.rawName || b.name || ''), 'th'));

  // คำนวณจำนวนรอบสำหรับแต่ละคนเพื่อใช้ใน Filter Pills
  const countsStats = useMemo(() => {
    let r0 = 0, r1 = 0, r2 = 0, r3Plus = 0, hasBeh = 0;
    students.forEach(student => {
      const c = st5Data.filter(d => d.uid === student.id || d.userId === student.id).length;
      const bCount = behaviorData.filter(d => isBehaviorForStudent(d, student)).length;
      if (c === 0) r0++;
      else if (c === 1) r1++;
      else if (c === 2) r2++;
      else if (c >= 3) r3Plus++;
      if (bCount > 0) hasBeh++;
    });
    return { r0, r1, r2, r3Plus, hasBeh, total: students.length };
  }, [students, st5Data, behaviorData]);

  // ค้นหาและกรองตามรอบการติดตาม หรือ ประวัติพฤติกรรม
  const filteredStudents = useMemo(() => {
    return students.filter(u => {
      const matchSearch = 
        (u.name && String(u.name).toLowerCase().includes(searchQuery.toLowerCase())) || 
        (u.rawName && String(u.rawName).toLowerCase().includes(searchQuery.toLowerCase())) ||
        (u.id && String(u.id).toLowerCase().includes(searchQuery.toLowerCase()));
      if (!matchSearch) return false;

      const st5Count = st5Data.filter(d => d.uid === u.id || d.userId === u.id).length;
      const behCount = behaviorData.filter(d => isBehaviorForStudent(d, u)).length;
      if (roundFilter === '0') return st5Count === 0;
      if (roundFilter === '1') return st5Count === 1;
      if (roundFilter === '2') return st5Count === 2;
      if (roundFilter === '3+') return st5Count >= 3;
      if (roundFilter === 'has_beh') return behCount > 0;
      return true;
    });
  }, [students, searchQuery, roundFilter, st5Data, behaviorData]);

  const selectedUser = users.find(u => u.id === selectedUserId);

  return (
    <div className="flex flex-col lg:flex-row gap-5 lg:h-[calc(100vh-110px)]">
      {/* 1. Sidebar แสดงรายชื่อ */}
      <div className={`w-full lg:w-[340px] xl:w-[360px] flex-shrink-0 flex flex-col gap-3.5 ${selectedUser ? 'hidden lg:flex' : 'flex'}`}>
        <div className="bg-white p-5 rounded-[2rem] shadow-sm border border-slate-100 shrink-0">
          <div className="flex items-center justify-between gap-2 mb-3">
            <h2 className="text-lg xl:text-xl font-black text-slate-800 flex items-center gap-2"><ClipboardList className="text-purple-400 shrink-0" size={22}/> รายชื่อในความดูแล</h2>
            <span className="bg-purple-100 text-purple-700 text-[11px] font-bold px-2.5 py-1 rounded-full whitespace-nowrap">ทั้งหมด {filteredStudents.length} รายการ</span>
          </div>
          <div className="flex flex-col gap-2.5">
             <div className="flex items-center justify-between gap-2 flex-wrap">
               <div className="inline-flex items-center gap-2 bg-purple-50 px-3 py-1 rounded-full border border-purple-100 max-w-full">
                 <span className="text-[10px] font-bold text-purple-400 shrink-0">สังกัด</span>
                 <span className="text-xs font-semibold text-purple-700 truncate">{profile.affiliation}</span>
               </div>
             </div>
             
             {/* Filter Input */}
             <div className="relative mt-0.5">
                <input 
                  type="text" 
                  placeholder="ค้นหารายชื่อ หรือ ID..." 
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  className="w-full pl-9 pr-4 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs focus:ring-4 focus:ring-purple-500/20 focus:border-purple-400 outline-none transition-all font-medium text-slate-700"
                />
                <svg xmlns="http://www.w3.org/2000/svg" className="h-4 w-4 absolute left-3 top-1/2 transform -translate-y-1/2 text-slate-400" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M21 21l-6-6m2-5a7 7 0 11-14 0 7 7 0 0114 0z" />
                </svg>
             </div>

             {/* Quick Filter Pills: จำแนกตามรายการติดตามครั้งที่ และ ประวัติพฤติกรรม */}
             <div className="flex flex-wrap items-center gap-1.5 pt-1">
               <button 
                 onClick={() => setRoundFilter('all')}
                 className={`px-2.5 py-1 rounded-full text-[11px] font-bold whitespace-nowrap transition border ${roundFilter === 'all' ? 'bg-purple-600 text-white border-purple-600 shadow-2xs' : 'bg-slate-50 text-slate-600 border-slate-200 hover:bg-slate-100'}`}
               >
                 ทั้งหมด ({countsStats.total})
               </button>
               <button 
                 onClick={() => setRoundFilter('has_beh')}
                 className={`px-2.5 py-1 rounded-full text-[11px] font-bold whitespace-nowrap transition border ${roundFilter === 'has_beh' ? 'bg-emerald-600 text-white border-emerald-600 shadow-2xs' : 'bg-emerald-50 text-emerald-700 border-emerald-200 hover:bg-emerald-100'}`}
               >
                 📋 มีประวัติพฤติกรรม ({countsStats.hasBeh})
               </button>
               <button 
                 onClick={() => setRoundFilter('1')}
                 className={`px-2.5 py-1 rounded-full text-[11px] font-bold whitespace-nowrap transition border ${roundFilter === '1' ? 'bg-indigo-600 text-white border-indigo-600 shadow-2xs' : 'bg-indigo-50 text-indigo-700 border-indigo-200 hover:bg-indigo-100'}`}
               >
                 รอบแรก ({countsStats.r1})
               </button>
               <button 
                 onClick={() => setRoundFilter('2')}
                 className={`px-2.5 py-1 rounded-full text-[11px] font-bold whitespace-nowrap transition border ${roundFilter === '2' ? 'bg-sky-600 text-white border-sky-600 shadow-2xs' : 'bg-sky-50 text-sky-700 border-sky-200 hover:bg-sky-100'}`}
               >
                 ติดตาม 2 ครั้ง ({countsStats.r2})
               </button>
               <button 
                 onClick={() => setRoundFilter('3+')}
                 className={`px-2.5 py-1 rounded-full text-[11px] font-bold whitespace-nowrap transition border ${roundFilter === '3+' ? 'bg-purple-600 text-white border-purple-600 shadow-2xs' : 'bg-purple-50 text-purple-700 border-purple-200 hover:bg-purple-100'}`}
               >
                 ติดตาม 3 ครั้ง+ ({countsStats.r3Plus})
               </button>
               <button 
                 onClick={() => setRoundFilter('0')}
                 className={`px-2.5 py-1 rounded-full text-[11px] font-bold whitespace-nowrap transition border ${roundFilter === '0' ? 'bg-slate-700 text-white border-slate-700 shadow-2xs' : 'bg-slate-100 text-slate-500 border-slate-200 hover:bg-slate-200'}`}
               >
                 ยังไม่ประเมิน ({countsStats.r0})
               </button>
             </div>
          </div>
        </div>

        {/* List of Users */}
        <div className="flex-1 overflow-y-auto custom-scrollbar pr-1 space-y-2.5 pb-6">
          {filteredStudents.map((student, index) => {
            const st5Count = st5Data.filter(d => d.uid === student.id || d.userId === student.id).length;
            const behCount = behaviorData.filter(d => isBehaviorForStudent(d, student)).length;
            const isSelected = selectedUserId === student.id;

            return (
              <div key={`${student.id}-${index}`} onClick={() => setSelectedUserId(student.id)} 
                   className={`p-3.5 rounded-[1.75rem] shadow-xs border flex justify-between items-center hover:shadow-md transition-all cursor-pointer group ${isSelected ? 'bg-purple-50 border-purple-200 ring-2 ring-purple-400/20' : 'bg-white border-slate-100 hover:border-purple-200'}`}>
                <div className="flex items-center gap-3 overflow-hidden">
                  <div className={`w-10 h-10 shrink-0 rounded-full flex items-center justify-center font-black text-sm shadow-inner border border-white transition-colors ${isSelected ? 'bg-purple-500 text-white' : 'bg-gradient-to-br from-purple-100 to-pink-100 text-purple-500'}`}>
                    {index + 1}
                  </div>
                  <div className="min-w-0">
                    <p className={`font-bold truncate text-sm transition ${isSelected ? 'text-purple-700' : 'text-slate-700 group-hover:text-purple-600'}`}>{student.name}</p>
                    <div className="flex items-center gap-1.5 mt-1 flex-wrap">
                      <span className="text-[10px] font-bold bg-slate-100 text-slate-500 px-1.5 py-0.5 rounded-md">
                        {student.accountType === 'student' ? 'นักเรียน' : student.accountType === 'teacher' ? 'ครู' : 'ชุมชน'}
                      </span>
                      {st5Count >= 2 ? (
                        <span className="text-[10px] font-bold bg-teal-50 text-teal-700 px-2 py-0.5 rounded-md border border-teal-200 flex items-center gap-1">
                          🔄 ติดตาม {st5Count} ครั้ง
                        </span>
                      ) : st5Count === 1 ? (
                        <span className="text-[10px] font-bold bg-indigo-50 text-indigo-700 px-2 py-0.5 rounded-md border border-indigo-200">
                          🌱 ประเมินรอบแรก
                        </span>
                      ) : (
                        <span className="text-[10px] font-bold bg-slate-100 text-slate-400 px-1.5 py-0.5 rounded-md">
                          ยังไม่ประเมิน
                        </span>
                      )}
                      {behCount > 0 && (
                        <span className="text-[10px] font-bold bg-emerald-50 text-emerald-700 px-2 py-0.5 rounded-md border border-emerald-200">
                          📋 พฤติกรรม {behCount} ครั้ง
                        </span>
                      )}
                    </div>
                  </div>
                </div>
                <div className={`w-8 h-8 shrink-0 rounded-full flex items-center justify-center transition-all shadow-2xs ${isSelected ? 'bg-purple-500 text-white' : 'bg-slate-50 text-slate-300 group-hover:bg-purple-400 group-hover:text-white'}`}>
                  <ChevronRight size={16} strokeWidth={3}/>
                </div>
              </div>
            );
          })}
          {filteredStudents.length === 0 && (
            <div className="bg-white p-8 rounded-[2rem] text-center border-2 border-dashed border-slate-200">
              <Users className="mx-auto text-slate-300 mb-3" size={36} />
              <p className="text-slate-500 font-medium text-sm">ไม่พบรายชื่อตามเงื่อนไขที่เลือก</p>
            </div>
          )}
        </div>
      </div>

      {/* 2. Main Content Area (จัดแนวขอบบนให้ตรงกับการ์ดรายชื่อซ้ายมืออย่างพอดี) */}
      <div className={`w-full lg:flex-1 min-w-0 overflow-y-auto custom-scrollbar pr-1 relative ${!selectedUser ? 'hidden lg:block' : 'block'}`}>
        {selectedUser ? (
          <div className="pb-8">
            <AdminStudentDetail 
              student={selectedUser} 
              st5History={st5Data.filter(d => d.uid === selectedUser.id || d.userId === selectedUser.id || ((d.rawUserName || d.userName) && (d.rawUserName || d.userName) === (selectedUser.rawName || selectedUser.name)))} 
              behaviorHistory={behaviorData.filter(d => isBehaviorForStudent(d, selectedUser))} 
              onBack={() => setSelectedUserId(null)} 
              triggerAlert={triggerAlert} 
              triggerConfirm={triggerConfirm} 
              triggerDownloadConsentPdf={triggerDownloadConsentPdf} 
            />
          </div>
        ) : (
          <div className="pb-8">
            <FollowUpTrackerView 
              students={students}
              st5Data={st5Data}
              behaviorData={behaviorData}
              onSelectStudent={(id) => setSelectedUserId(id)}
              showAffiliation={false}
              title="ภาพรวมและจำแนกการติดตามประเมินผล"
              subtitle={`สังกัด: ${profile.affiliation} • วิเคราะห์ข้อมูลการคัดกรองสุขภาพจิต (ST-5) และประวัติการประเมินพฤติกรรม แยกตามรายการติดตามครั้งที่`}
            />
          </div>
        )}
      </div>
    </div>
  );
}

function AdminStudentDetail({ student, st5History, behaviorHistory, onBack, triggerAlert, triggerConfirm, triggerDownloadConsentPdf }) {
  const [showSt5Form, setShowSt5Form] = useState(false);
  const [editingSt5, setEditingSt5] = useState(null);
  const [showBehaviorForm, setShowBehaviorForm] = useState(false);
  const [editingBehavior, setEditingBehavior] = useState(null);
  const [viewingSt5Result, setViewingSt5Result] = useState(null); 
  const [viewingBehaviorResult, setViewingBehaviorResult] = useState(null);
  const [editingUser, setEditingUser] = useState(false);
  const [st5RoundFilter, setSt5RoundFilter] = useState('all');
  const [behaviorRoundFilter, setBehaviorRoundFilter] = useState('all');

  const filteredSt5History = useMemo(() => {
    if (st5RoundFilter === 'all') return st5History;
    return st5History.filter((_, idx) => (st5History.length - idx).toString() === st5RoundFilter);
  }, [st5History, st5RoundFilter]);

  const filteredBehaviorHistory = useMemo(() => {
    if (behaviorRoundFilter === 'all') return behaviorHistory;
    return behaviorHistory.filter((_, idx) => (behaviorHistory.length - idx).toString() === behaviorRoundFilter);
  }, [behaviorHistory, behaviorRoundFilter]);

  // สรุปจำนวนข้อพฤติกรรมเชิงบวกและเชิงลบสะสมของผู้เรียนคนนี้
  const behaviorSummaryTotals = useMemo(() => {
    let desTotal = 0;
    let undTotal = 0;
    behaviorHistory.forEach(item => {
      const { desirable, undesirable } = extractBehaviorSelections(item);
      desTotal += desirable.length;
      undTotal += undesirable.length;
    });
    return { desTotal, undTotal };
  }, [behaviorHistory]);

  const handleSaveUser = async (uid, updatedData) => {
    await updateDoc(doc(db, 'artifacts', appId, 'public', 'data', 'users', uid), updatedData);
    syncToGoogleSheet('EDIT_USER', { uid, ...updatedData });
    setEditingUser(false);
    triggerAlert('อัปเดตข้อมูลผู้ใช้งานสำเร็จ ✦', 'success');
  };

  const handleDeleteUser = () => {
    triggerConfirm(`ลบผู้ใช้ "${student.name}" ออกจากระบบถาวร ยืนยันหรือไม่?`, async () => {
      await deleteDoc(doc(db, 'artifacts', appId, 'public', 'data', 'users', student.id));
      syncToGoogleSheet('DELETE_USER', { uid: student.id });
      triggerAlert('ลบข้อมูลผู้ใช้งานเรียบร้อยแล้วค่ะ', 'success');
      onBack();
    }, 'danger');
  };

  const saveSuggestion = async (docId, text) => {
    await updateDoc(doc(db, 'artifacts', appId, 'public', 'data', 'st5', docId), { suggestion: text });
    triggerAlert('บันทึกคำแนะนำความห่วงใยเรียบร้อยแล้วค่ะ ✦', 'success');
  };

  const deleteSt5 = (st5Id, timestamp) => {
    triggerConfirm('ยืนยันการลบประวัติคัดกรอง ST-5 นี้ออกจากระบบ?', async () => {
      await deleteDoc(doc(db, 'artifacts', appId, 'public', 'data', 'st5', st5Id));
      syncToGoogleSheet('DELETE_ST5', { targetName: student.rawName || student.name, timestamp: timestamp });
      triggerAlert('ลบประวัติ ST-5 เรียบร้อยแล้วค่ะ', 'success');
    }, 'danger');
  };

  const deleteBehavior = (behId, timestamp) => {
    triggerConfirm('ยืนยันการลบประวัติประเมินพฤติกรรมนี้ออกจากระบบ?', async () => {
      await deleteDoc(doc(db, 'artifacts', appId, 'public', 'data', 'behaviors', behId));
      syncToGoogleSheet('DELETE_BEHAVIOR', { targetName: student.rawName || student.name, timestamp: timestamp });
      triggerAlert('ลบประวัติพฤติกรรมเรียบร้อยแล้วค่ะ', 'success');
    }, 'danger');
  };

  return (
    <div className="max-w-6xl mx-auto space-y-6">
      {editingUser && (
        <EditUserModal 
          user={student} 
          onClose={() => setEditingUser(false)} 
          onSave={handleSaveUser} 
        />
      )}
      <button onClick={onBack} className="text-slate-500 hover:text-purple-600 mb-2 flex items-center gap-2 font-bold transition bg-white px-4 py-2 rounded-full shadow-sm border border-slate-200 w-fit text-xs md:text-sm cursor-pointer">
        <ChevronRight className="rotate-180" size={16}/> กลับไปหน้าภาพรวม / รายชื่อผู้เรียน
      </button>

      <div className="flex flex-col md:flex-row md:items-center justify-between gap-6 bg-white p-6 md:p-8 rounded-[2.5rem] shadow-sm border border-slate-100">
        <div className="flex items-center gap-5">
           <div className="w-20 h-20 bg-gradient-to-br from-indigo-100 to-purple-100 rounded-full flex items-center justify-center text-purple-600 font-black text-3xl shadow-inner border-2 border-white">
              {student.name.charAt(0)}
           </div>
           <div>
             <div className="flex items-center gap-3 flex-wrap">
               <h2 className="text-2xl md:text-3xl font-black text-slate-800 tracking-tight">{student.name}</h2>
               <PrivacyToggleButton compact />
             </div>
             <div className="flex items-center gap-2 mt-2 flex-wrap">
                <p className="text-slate-500 text-sm font-medium bg-slate-50 px-3 py-1 rounded-lg">ID: {student.id}</p>
                {student.affiliation && (
                  <span className="text-xs font-bold text-purple-700 bg-purple-50 px-3 py-1 rounded-lg border border-purple-100">
                    {displayAffiliation(student.affiliation)}
                  </span>
                )}
                <button onClick={() => setEditingUser(true)} className="text-sky-500 hover:bg-sky-50 px-3 py-1 rounded-lg text-xs font-bold transition">แก้ไขข้อมูล</button>
                <button onClick={handleDeleteUser} className="text-rose-500 hover:text-white hover:bg-rose-500 px-3 py-1 rounded-lg text-xs font-bold transition border border-rose-100 hover:border-rose-500">ลบข้อมูลผู้ใช้</button>
             </div>
           </div>
        </div>
        <div className="flex flex-col md:flex-row gap-2 w-full md:w-auto">
          {triggerDownloadConsentPdf && (
            <button onClick={() => triggerDownloadConsentPdf(student)} className="bg-purple-100 text-purple-700 px-6 py-4 rounded-2xl font-bold hover:bg-purple-200 shadow-sm transition w-full md:w-auto text-sm flex items-center justify-center gap-2">
              <Download size={18} /> โหลด Consent Form
            </button>
          )}
          <button onClick={() => {
               if (st5History.length === 0) {
                 triggerAlert('ไม่สามารถประเมินพฤติกรรมได้ เนื่องจากยังไม่มีข้อมูลการประเมินสุขภาพจิต (ST-5)', 'error');
                 return;
              }
              if (showBehaviorForm && !editingBehavior) {
                 setShowBehaviorForm(false);
              } else {
                 setEditingBehavior(null);
                 setShowBehaviorForm(true);
                 setViewingBehaviorResult(null);
              }
            }} 
             className="bg-slate-800 text-white px-6 py-4 rounded-2xl font-bold hover:bg-slate-700 shadow-md transition w-full md:w-auto text-sm"
          >
            {showBehaviorForm && !editingBehavior ? 'ปิดฟอร์มประเมิน' : '+ ประเมินพฤติกรรม'}
          </button>
        </div>
      </div>

      {/* POPUP MODAL: รายละเอียดวิชาการ ST-5 */}
      {viewingSt5Result && (
        <ST5ResultModal result={viewingSt5Result} isTeacherView={true} onSummaryClose={() => setViewingSt5Result(null)} />
      )}

      {/* POPUP MODAL: แผนพัฒนาพฤติกรรมย้อนหลัง */}
      {viewingBehaviorResult && (
        <BehaviorResultSummary selections={viewingBehaviorResult} onSummaryClose={() => setViewingBehaviorResult(null)} />
      )}

      {/* POPUP MODAL: แก้ไขผลการประเมิน ST-5 (เด้งกลางหน้าจอทันทีเมื่อกดปุ่มแก้ไข) */}
      {showSt5Form && (
        <div
          className="fixed inset-0 z-[160] flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-sm overflow-y-auto animate-in fade-in duration-200"
          onClick={() => { setShowSt5Form(false); setEditingSt5(null); }}
        >
          <div
            key={editingSt5?.id || editingSt5?.timestamp || 'st5-edit-modal'}
            className="w-full max-w-3xl my-8 relative"
            onClick={(e) => e.stopPropagation()}
          >
            <ST5Form
              initialData={editingSt5}
              studentName={student.name}
              onCancel={() => { setShowSt5Form(false); setEditingSt5(null); }}
              onSubmit={async (answers, totalScore, customTimestamp) => {
                try {
                  const finalTimestamp = customTimestamp || editingSt5?.timestamp || Date.now();
                  const updatedSt5 = {
                    answers,
                    score: totalScore,
                    level: calculateST5(totalScore).level,
                    timestamp: finalTimestamp,
                  };
                  if (editingSt5 && editingSt5.id) {
                    await updateDoc(doc(db, 'artifacts', appId, 'public', 'data', 'st5', String(editingSt5.id)), updatedSt5);
                    syncToGoogleSheet('EDIT_ST5', {
                      targetName: student.rawName || student.name,
                      oldTimestamp: editingSt5.timestamp,
                      ...updatedSt5,
                    });
                    const formattedDate = new Date(finalTimestamp).toLocaleDateString('th-TH');
                    triggerAlert(`อัปเดตผลประเมิน ST-5 (วันที่ ${formattedDate} • ${totalScore} คะแนน - ${updatedSt5.level}) เรียบร้อยแล้วค่ะ ✦`, 'success');
                  } else {
                    const newPayload = {
                      uid: student.id,
                      userName: student.rawName || student.name,
                      ...updatedSt5,
                      suggestion: editingSt5?.suggestion || ''
                    };
                    await addDoc(collection(db, 'artifacts', appId, 'public', 'data', 'st5'), newPayload);
                    syncToGoogleSheet('ADD_ST5', newPayload);
                    triggerAlert('บันทึกผลประเมิน ST-5 เรียบร้อยแล้วค่ะ ✦', 'success');
                  }
                  setShowSt5Form(false);
                  setEditingSt5(null);
                } catch (err: any) {
                  triggerAlert('เกิดข้อผิดพลาดในการบันทึกผล ST-5: ' + (err?.message || 'กรุณาลองใหม่อีกครั้ง'), 'error');
                }
              }}
            />
          </div>
        </div>
      )}

      {/* POPUP MODAL: ประเมินหรือแก้ไขพฤติกรรม */}
      {showBehaviorForm && (
        <div
          className="fixed inset-0 z-[160] flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-sm overflow-y-auto animate-in fade-in duration-200"
          onClick={() => { setShowBehaviorForm(false); setEditingBehavior(null); }}
        >
          <div
            key={editingBehavior?.id || 'beh-modal'}
            className="w-full max-w-4xl my-8 relative"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="mb-3 flex justify-end">
              <button
                onClick={() => { setShowBehaviorForm(false); setEditingBehavior(null); }}
                className="px-4 py-2 rounded-full bg-white text-slate-600 hover:text-rose-600 font-bold text-xs shadow-md flex items-center gap-1.5 cursor-pointer"
              >
                <X size={15} /> ปิดหน้าต่างฟอร์มพฤติกรรม
              </button>
            </div>
            <BehaviorForm 
              targetUser={student} 
              initialData={editingBehavior}
              st5History={st5History}
              behaviorHistory={behaviorHistory}
              triggerAlert={triggerAlert}
              onDone={() => { 
                setShowBehaviorForm(false); 
                setEditingBehavior(null);
                triggerAlert(editingBehavior ? 'อัปเดตผลการประเมินพฤติกรรมเรียบร้อย' : 'บันทึกผลการประเมินพฤติกรรมลงระบบเรียบร้อย', 'success'); 
              }} 
            />
          </div>
        </div>
      )}

      {/* 📊 กราฟเส้น (AreaChart) แสดงแนวโน้มคะแนน ST-5 ย้อนหลัง */}
      <StudentST5TrendChart st5History={st5History} studentName={student.name} />

      <div className="grid lg:grid-cols-2 gap-6">
        <div className="bg-white p-6 md:p-8 rounded-[2.5rem] shadow-sm border border-slate-100">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 mb-6">
            <h3 className="font-black text-lg text-slate-800 flex items-center gap-2">
              <HeartPulse className="text-pink-400"/> ประวัติการคัดกรองสุขภาพจิต (ST-5)
            </h3>
            <span className="text-xs font-bold text-pink-600 bg-pink-50 px-3 py-1 rounded-full border border-pink-100 self-start sm:self-auto">
              ประเมินทั้งหมด {st5History.length} ครั้ง
            </span>
          </div>

          {/* แถบตัวกรองจำแนกครั้งที่ ST-5 */}
          {st5History.length > 1 && (
            <div className="flex items-center gap-1.5 overflow-x-auto pb-2 hide-scrollbar mb-4">
              <span className="text-xs font-bold text-slate-400 mr-1 flex items-center gap-1 shrink-0"><Filter size={12}/> จำแนกครั้งที่:</span>
              <button
                onClick={() => setSt5RoundFilter('all')}
                className={`px-2.5 py-1 rounded-full text-xs font-bold whitespace-nowrap transition border ${st5RoundFilter === 'all' ? 'bg-pink-500 text-white border-pink-500 shadow-xs' : 'bg-slate-50 text-slate-600 border-slate-200 hover:bg-slate-100'}`}
              >
                ทั้งหมด ({st5History.length})
              </button>
              {st5History.map((_, idx) => {
                const roundNum = st5History.length - idx;
                const isBaseline = roundNum === 1;
                const isLatest = idx === 0;
                return (
                  <button
                    key={`st5-rf-${roundNum}`}
                    onClick={() => setSt5RoundFilter(roundNum.toString())}
                    className={`px-2.5 py-1 rounded-full text-xs font-bold whitespace-nowrap transition border ${st5RoundFilter === roundNum.toString() ? 'bg-pink-500 text-white border-pink-500 shadow-xs' : 'bg-pink-50 text-pink-700 border-pink-200 hover:bg-pink-100'}`}
                  >
                    ครั้งที่ {roundNum} {isLatest && '(ล่าสุด)'} {isBaseline && !isLatest && '(แรกเริ่ม)'}
                  </button>
                );
              })}
            </div>
          )}

          <div className="space-y-4">
            {filteredSt5History.map((item) => {
              const actualRoundNum = st5History.length - st5History.indexOf(item);
              const status = calculateST5(item.score);
              return (
                <div key={`${item.id}-${actualRoundNum}`} className="p-5 md:p-6 border border-slate-100 rounded-[2rem] bg-slate-50/50 space-y-4">
                  <div className="flex flex-wrap justify-between items-center gap-3">
                    <span className="text-sm font-medium text-slate-500 bg-white px-3 py-1 rounded-full border border-slate-200 shadow-sm">
                      <span className="font-bold text-sky-500 mr-2">ครั้งที่ {actualRoundNum}</span>
                      {new Date(item.timestamp).toLocaleDateString('th-TH')}
                    </span>
                    <div className="flex items-center gap-2">
                      <button onClick={() => setViewingSt5Result({ score: item.score, ...status })} className="text-[11px] bg-white text-purple-600 px-3 py-1.5 border border-purple-200 rounded-full hover:bg-purple-50 transition font-bold shadow-sm">
                        แนวทางวิชาการ
                      </button>
                      <button onClick={() => { setEditingSt5(item); setShowSt5Form(true); }} className="text-[11px] bg-sky-50 text-sky-600 px-3 py-1.5 border border-sky-200 rounded-full hover:bg-sky-100 transition font-bold shadow-sm">
                        แก้ไข
                      </button>
                      <button onClick={() => deleteSt5(item.id, item.timestamp)} className="text-[11px] bg-rose-50 text-rose-600 px-3 py-1.5 border border-rose-200 rounded-full hover:bg-rose-100 transition font-bold shadow-sm">
                        ลบ
                      </button>
                      <span className={`px-3 py-1.5 rounded-full text-[11px] font-bold border shadow-sm ${status.color}`}>
                        {item.level || status.level} ({item.score})
                      </span>
                    </div>
                  </div>
                  <textarea 
                    className="w-full p-4 text-sm border border-slate-200 rounded-2xl outline-none focus:ring-4 focus:ring-purple-500/20 focus:border-purple-400 focus:bg-white transition bg-slate-100/50 text-slate-700 resize-none"
                    placeholder="ฝากข้อความให้กำลังใจ หรือ ข้อเสนอแนะ (พิมพ์แล้วระบบบันทึกให้อัตโนมัติ)..."
                    defaultValue={item.suggestion}
                    onBlur={(e) => { if(e.target.value !== item.suggestion) saveSuggestion(item.id, e.target.value); }}
                    rows="2"
                  />
                </div>
              );
            })}
            {filteredSt5History.length === 0 && <p className="text-sm text-slate-400 text-center py-10">ไม่พบรายการประเมินตามตัวกรอง</p>}
          </div>
        </div>

        <div className="bg-white p-6 md:p-8 rounded-[2.5rem] shadow-sm border border-slate-100">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 mb-5">
            <h3 className="font-black text-lg text-slate-800 flex items-center gap-2">
              <Star className="text-amber-400"/> ประวัติการประเมินพฤติกรรม (บวก / ลบ)
            </h3>
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="text-xs font-bold text-amber-700 bg-amber-50 px-3 py-1 rounded-full border border-amber-200">
                บันทึก {behaviorHistory.length} ครั้ง
              </span>
              {behaviorSummaryTotals.desTotal > 0 && (
                <span className="text-[11px] font-bold text-teal-700 bg-teal-50 px-2.5 py-1 rounded-full border border-teal-200">
                  เชิงบวก {behaviorSummaryTotals.desTotal} ข้อ
                </span>
              )}
              {behaviorSummaryTotals.undTotal > 0 && (
                <span className="text-[11px] font-bold text-rose-700 bg-rose-50 px-2.5 py-1 rounded-full border border-rose-200">
                  เฝ้าระวัง {behaviorSummaryTotals.undTotal} ข้อ
                </span>
              )}
            </div>
          </div>

          {/* แถบตัวกรองจำแนกครั้งที่ พฤติกรรม */}
          {behaviorHistory.length > 1 && (
            <div className="flex items-center gap-1.5 overflow-x-auto pb-2 hide-scrollbar mb-4">
              <span className="text-xs font-bold text-slate-400 mr-1 flex items-center gap-1 shrink-0"><Filter size={12}/> จำแนกครั้งที่:</span>
              <button
                onClick={() => setBehaviorRoundFilter('all')}
                className={`px-2.5 py-1 rounded-full text-xs font-bold whitespace-nowrap transition border ${behaviorRoundFilter === 'all' ? 'bg-amber-500 text-white border-amber-500 shadow-xs' : 'bg-slate-50 text-slate-600 border-slate-200 hover:bg-slate-100'}`}
              >
                ทั้งหมด ({behaviorHistory.length})
              </button>
              {behaviorHistory.map((_, idx) => {
                const roundNum = behaviorHistory.length - idx;
                const isLatest = idx === 0;
                return (
                  <button
                    key={`beh-rf-${roundNum}`}
                    onClick={() => setBehaviorRoundFilter(roundNum.toString())}
                    className={`px-2.5 py-1 rounded-full text-xs font-bold whitespace-nowrap transition border ${behaviorRoundFilter === roundNum.toString() ? 'bg-amber-500 text-white border-amber-500 shadow-xs' : 'bg-amber-50 text-amber-800 border-amber-200 hover:bg-amber-100'}`}
                  >
                    ครั้งที่ {roundNum} {isLatest && '(ล่าสุด)'}
                  </button>
                );
              })}
            </div>
          )}

          <div className="space-y-4">
            {filteredBehaviorHistory.map((item) => {
              const actualRoundNum = behaviorHistory.length - behaviorHistory.indexOf(item);
              const { desirable: desItems, undesirable: undItems } = extractBehaviorSelections(item);
              return (
                <div key={`${item.id}-${actualRoundNum}`} className="p-5 md:p-6 border border-slate-100 rounded-[2rem] bg-white shadow-sm hover:shadow-md transition space-y-4">
                  <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center border-b pb-3 gap-3">
                     <div className="flex flex-col gap-1">
                       <span className="text-sm font-medium text-slate-500 bg-slate-50 px-3 py-1.5 rounded-full border border-slate-200">
                          <span className="font-bold text-purple-500 mr-2">ครั้งที่ {actualRoundNum}</span>
                          {new Date(item.timestamp).toLocaleString('th-TH')}
                        </span>
                        {item.st5RoundId && (
                          <span className="text-xs font-bold text-slate-400 pl-2">
                             📌 อ้างอิง: ST-5 ครั้งที่ {
                               st5History.findIndex(s => s.id === item.st5RoundId) !== -1 
                                 ? st5History.length - st5History.findIndex(s => s.id === item.st5RoundId)
                                 : '?'
                             }
                          </span>
                        )}
                     </div>
                      
                      <div className="flex items-center gap-2 w-full sm:w-auto overflow-x-auto pb-1 sm:pb-0">
                        <button onClick={() => setViewingBehaviorResult({ desirable: desItems, undesirable: undItems })} className="text-[11px] bg-teal-50 text-teal-700 px-3 py-1.5 border border-teal-200 rounded-full hover:bg-teal-100 transition font-bold shadow-sm whitespace-nowrap">
                          แผนพัฒนา
                        </button>
                        <button onClick={() => { setEditingBehavior({ ...item, selections: { desirable: desItems, undesirable: undItems } }); setShowBehaviorForm(true); }} className="text-[11px] bg-sky-50 text-sky-600 px-3 py-1.5 border border-sky-200 rounded-full hover:bg-sky-100 transition font-bold shadow-sm">
                          แก้ไข
                        </button>
                        <button onClick={() => deleteBehavior(item.id, item.timestamp)} className="text-[11px] bg-rose-50 text-rose-600 px-3 py-1.5 border border-rose-200 rounded-full hover:bg-rose-100 transition font-bold shadow-sm">
                          ลบ
                        </button>
                      </div>
                  </div>
                  <div className="space-y-3">
                    {desItems.length > 0 && (
                      <div className="bg-teal-50/30 p-3 rounded-xl border border-teal-100/50">
                        <p className="text-[10px] font-bold text-teal-600 mb-1.5 uppercase tracking-wide">จุดเด่น / พฤติกรรมพึงประสงค์ ({desItems.length} ข้อ)</p>
                        <ul className="text-xs space-y-1">
                          {desItems.map((k, idx) => <li key={`des-${idx}-${k}`} className="flex items-center gap-2 text-slate-700 font-medium"><CheckCircle2 size={14} className="text-teal-500 shrink-0"/> <span>{k}</span></li>)}
                        </ul>
                      </div>
                    )}
                    {undItems.length > 0 && (
                      <div className="bg-rose-50/30 p-3 rounded-xl border border-rose-100/50">
                        <p className="text-[10px] font-bold text-rose-600 mb-1.5 uppercase tracking-wide">สิ่งที่ควรเฝ้าระวัง ({undItems.length} ข้อ)</p>
                        <ul className="text-xs space-y-1">
                          {undItems.map((k, idx) => <li key={`und-${idx}-${k}`} className="flex items-center gap-2 text-slate-700 font-medium"><AlertCircle size={14} className="text-rose-400 shrink-0"/> <span>{k}</span></li>)}
                        </ul>
                      </div>
                    )}
                    {desItems.length === 0 && undItems.length === 0 && <p className="text-sm text-slate-400 italic px-2">ไม่ได้ระบุพฤติกรรมในรอบนี้</p>}
                  </div>
                </div>
              );
            })}
             {filteredBehaviorHistory.length === 0 && <p className="text-sm text-slate-400 text-center py-10">ไม่พบรายการประเมินพฤติกรรมตามตัวกรอง</p>}
          </div>
        </div>
      </div>
    </div>
  );
}

// ==========================================

// IMPORT DASHBOARD
// ==========================================
function ImportDashboard({ triggerAlert, triggerConfirm, profile }) {
  const [inputText, setInputText] = useState('');
  const [parsedData, setParsedData] = useState([]);
  const [affiliation, setAffiliation] = useState(schoolOptions[0]);
  const [isImporting, setIsImporting] = useState(false);
  const [duplicateCheck, setDuplicateCheck] = useState(null);
  const [importSummary, setImportSummary] = useState(null);
  const [restoreStatus, setRestoreStatus] = useState(null);

  // Backup & Restore Filter States
  const [backupModel, setBackupModel] = useState('all');
  const [backupDistrict, setBackupDistrict] = useState('all');
  const [backupArea, setBackupArea] = useState('all');
  const [isBackingUp, setIsBackingUp] = useState(false);
  const [backupSummary, setBackupSummary] = useState(null);

  // Pending restore file data awaiting confirmation with summary
  const [pendingRestore, setPendingRestore] = useState(null);
  const [restoreFilterModel, setRestoreFilterModel] = useState('all');
  const [restoreFilterDistrict, setRestoreFilterDistrict] = useState('all');
  const [restoreFilterArea, setRestoreFilterArea] = useState('all');
  const [restoreSummary, setRestoreSummary] = useState(null);

  // Computed available target areas based on selected backup model and district
  const availableBackupAreas = useMemo(() => {
    return [...schoolOptions, ...communityOptions].filter(aff => {
      const meta = getAreaMetadata(aff);
      if (backupModel !== 'all' && meta.model !== backupModel) return false;
      if (backupDistrict !== 'all' && meta.district !== backupDistrict) return false;
      return true;
    });
  }, [backupModel, backupDistrict]);

  // Execute Filtered Backup
  const handleFilteredBackup = async () => {
    const filterDesc = [
      backupModel !== 'all' ? `โมเดล: ${backupModel}` : 'ทุกโมเดล',
      backupDistrict !== 'all' ? `อำเภอ: ${backupDistrict}` : 'ทุกอำเภอ',
      backupArea !== 'all' ? `พื้นที่: ${backupArea}` : 'ทุกพื้นที่เป้าหมาย'
    ].join(' | ');

    triggerConfirm(`ยืนยันการสำรองข้อมูลตามเงื่อนไข (${filterDesc}) ใช่หรือไม่?`, async () => {
      setIsBackingUp(true);
      try {
        const usersSnap = await getDocs(collection(db, 'artifacts', appId, 'public', 'data', 'users'));
        const st5Snap = await getDocs(collection(db, 'artifacts', appId, 'public', 'data', 'st5'));
        const behSnap = await getDocs(collection(db, 'artifacts', appId, 'public', 'data', 'behaviors'));

        const allUsers = usersSnap.docs.map(d => ({ id: d.id, ...d.data() }));
        const allSt5 = st5Snap.docs.map(d => ({ id: d.id, ...d.data() }));
        const allBeh = behSnap.docs.map(d => ({ id: d.id, ...d.data() }));

        // Map users to lookup by username/id
        const userAffilMap: Record<string, string> = {};
        allUsers.forEach(u => {
          if (u.id) userAffilMap[String(u.id).toLowerCase()] = u.affiliation || '';
          if (u.username) userAffilMap[String(u.username).toLowerCase()] = u.affiliation || '';
        });

        // Filter predicate
        const matchesFilter = (aff: string) => {
          const meta = getAreaMetadata(aff);
          if (backupModel !== 'all' && meta.model !== backupModel) return false;
          if (backupDistrict !== 'all' && meta.district !== backupDistrict) return false;
          if (backupArea !== 'all' && aff !== backupArea) return false;
          return true;
        };

        const filteredUsers = allUsers.filter(u => matchesFilter(u.affiliation || ''));
        const allowedUserKeys = new Set(filteredUsers.flatMap(u => [
          String(u.id).toLowerCase(),
          String(u.username || '').toLowerCase()
        ]).filter(Boolean));

        const filteredSt5 = allSt5.filter(s => {
          const uidKey = String(s.uid || s.userId || '').toLowerCase();
          if (allowedUserKeys.has(uidKey)) return true;
          const userAff = userAffilMap[uidKey];
          return userAff ? matchesFilter(userAff) : false;
        });

        const filteredBeh = allBeh.filter(b => {
          const targetKey = String(b.targetUid || '').toLowerCase();
          if (allowedUserKeys.has(targetKey)) return true;
          const userAff = userAffilMap[targetKey];
          return userAff ? matchesFilter(userAff) : false;
        });

        const totalExported = filteredUsers.length + filteredSt5.length + filteredBeh.length;
        if (totalExported === 0) {
          triggerAlert('ไม่พบข้อมูลตามเงื่อนไขที่เลือกเพื่อส่งออก', 'error');
          setIsBackingUp(false);
          return;
        }

        const data = {
          metadata: {
            model: backupModel,
            district: backupDistrict,
            area: backupArea,
            exportedAt: new Date().toISOString(),
            totalUsers: filteredUsers.length,
            totalSt5: filteredSt5.length,
            totalBehaviors: filteredBeh.length
          },
          users: filteredUsers,
          st5: filteredSt5,
          behaviors: filteredBeh,
          timestamp: new Date().toISOString()
        };

        const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        const safeAreaName = backupArea !== 'all' ? `_${backupArea}` : (backupDistrict !== 'all' ? `_${backupDistrict}` : '');
        a.download = `st5_backup${safeAreaName}_${new Date().toISOString().split('T')[0]}.json`;
        document.body.appendChild(a);
        a.click();
        document.body.removeChild(a);
        URL.revokeObjectURL(url);

        // Show Export Summary Modal
        setBackupSummary({
          filterDesc,
          model: backupModel,
          district: backupDistrict,
          area: backupArea,
          usersCount: filteredUsers.length,
          st5Count: filteredSt5.length,
          behaviorsCount: filteredBeh.length,
          total: totalExported
        });
        triggerAlert(`สำรองข้อมูลสำเร็จ รวม ${totalExported} รายการ`, 'success');
      } catch (err: any) {
        triggerAlert('เกิดข้อผิดพลาดในการสำรองข้อมูล: ' + err.message, 'error');
      } finally {
        setIsBackingUp(false);
      }
    });
  };

  // Inspect uploaded JSON file and open Filter/Review modal
  const handleRestoreFileSelected = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    const reader = new FileReader();
    reader.onload = (evt) => {
      try {
        const data = JSON.parse(evt.target?.result as string);
        if (!data.users || !data.st5 || !data.behaviors) {
          triggerAlert('ไฟล์สำรองข้อมูลไม่ถูกต้อง หรือไม่สมบูรณ์ (ต้องมีข้อมูล users, st5, behaviors)', 'error');
          return;
        }

        // Set pending file for filtered import modal
        setPendingRestore(data);
        setRestoreFilterModel(data.metadata?.model || 'all');
        setRestoreFilterDistrict(data.metadata?.district || 'all');
        setRestoreFilterArea(data.metadata?.area || 'all');
      } catch (err) {
        triggerAlert('ไม่สามารถอ่านไฟล์ JSON ได้ หรือรูปแบบไฟล์ไม่ถูกต้อง', 'error');
      }
    };
    reader.readAsText(file);
    e.target.value = ''; // Reset input
  };

  // Execute Filtered Restore
  const executeRestore = async () => {
    if (!pendingRestore) return;

    // Filter items according to selected restore filters
    const matchesRestoreFilter = (aff: string) => {
      const meta = getAreaMetadata(aff);
      if (restoreFilterModel !== 'all' && meta.model !== restoreFilterModel) return false;
      if (restoreFilterDistrict !== 'all' && meta.district !== restoreFilterDistrict) return false;
      if (restoreFilterArea !== 'all' && aff !== restoreFilterArea) return false;
      return true;
    };

    const userAffilInFile: Record<string, string> = {};
    pendingRestore.users.forEach((u: any) => {
      if (u.id) userAffilInFile[String(u.id).toLowerCase()] = u.affiliation || '';
      if (u.username) userAffilInFile[String(u.username).toLowerCase()] = u.affiliation || '';
    });

    const targetUsers = pendingRestore.users.filter((u: any) => matchesRestoreFilter(u.affiliation || ''));
    const targetUserKeys = new Set(targetUsers.flatMap((u: any) => [
      String(u.id).toLowerCase(),
      String(u.username || '').toLowerCase()
    ]).filter(Boolean));

    const targetSt5 = pendingRestore.st5.filter((s: any) => {
      const uidKey = String(s.uid || s.userId || '').toLowerCase();
      if (targetUserKeys.has(uidKey)) return true;
      const aff = userAffilInFile[uidKey];
      return aff ? matchesRestoreFilter(aff) : (restoreFilterArea === 'all' && restoreFilterDistrict === 'all' && restoreFilterModel === 'all');
    });

    const targetBeh = pendingRestore.behaviors.filter((b: any) => {
      const targetKey = String(b.targetUid || '').toLowerCase();
      if (targetUserKeys.has(targetKey)) return true;
      const aff = userAffilInFile[targetKey];
      return aff ? matchesRestoreFilter(aff) : (restoreFilterArea === 'all' && restoreFilterDistrict === 'all' && restoreFilterModel === 'all');
    });

    const totalToRestore = targetUsers.length + targetSt5.length + targetBeh.length;
    if (totalToRestore === 0) {
      triggerAlert('ไม่พบรายการข้อมูลในไฟล์ที่ตรงกับเงื่อนไขการนำเข้าที่เลือก', 'error');
      return;
    }

    const filterDesc = [
      restoreFilterModel !== 'all' ? `โมเดล: ${restoreFilterModel}` : 'ทุกโมเดล',
      restoreFilterDistrict !== 'all' ? `อำเภอ: ${restoreFilterDistrict}` : 'ทุกอำเภอ',
      restoreFilterArea !== 'all' ? `พื้นที่: ${restoreFilterArea}` : 'ทุกพื้นที่เป้าหมาย'
    ].join(' | ');

    setPendingRestore(null); // Close filter dialog

    triggerConfirm(
      `คำเตือน: ยืนยันการนำเข้า/กู้คืนข้อมูล (${filterDesc})\n` +
      `ผู้ใช้: ${targetUsers.length} รายการ\n` +
      `ST-5: ${targetSt5.length} รายการ\n` +
      `พฤติกรรม: ${targetBeh.length} รายการ\n` +
      `รวมทั้งสิ้น ${totalToRestore} รายการ เพิ่ม/ทับลงในฐานข้อมูล Firestore หรือไม่?`,
      async () => {
        try {
          setRestoreStatus({
            isRestoring: true,
            current: 0,
            total: totalToRestore,
            message: 'เริ่มต้นการกู้คืนข้อมูล...',
            finished: false,
            error: null
          });
          let currentCount = 0;

          // 1. Users
          for (const u of targetUsers) {
            const { id, ...rest } = u;
            const docId = id || u.username;
            await setDoc(doc(db, 'artifacts', appId, 'public', 'data', 'users', String(docId).toLowerCase()), rest);
            currentCount++;
            setRestoreStatus(prev => ({ ...prev, current: currentCount, message: `กำลังกู้คืนข้อมูลผู้ใช้ (${currentCount}/${totalToRestore})` }));
          }

          // 2. ST5
          for (const s of targetSt5) {
            const { id, ...rest } = s;
            if (id) {
              await setDoc(doc(db, 'artifacts', appId, 'public', 'data', 'st5', id), rest);
            } else {
              await addDoc(collection(db, 'artifacts', appId, 'public', 'data', 'st5'), rest);
            }
            currentCount++;
            setRestoreStatus(prev => ({ ...prev, current: currentCount, message: `กำลังกู้คืนข้อมูล ST-5 (${currentCount}/${totalToRestore})` }));
          }

          // 3. Behaviors
          for (const b of targetBeh) {
            const { id, ...rest } = b;
            if (id) {
              await setDoc(doc(db, 'artifacts', appId, 'public', 'data', 'behaviors', id), rest);
            } else {
              await addDoc(collection(db, 'artifacts', appId, 'public', 'data', 'behaviors'), rest);
            }
            currentCount++;
            setRestoreStatus(prev => ({ ...prev, current: currentCount, message: `กำลังกู้คืนข้อมูลพฤติกรรม (${currentCount}/${totalToRestore})` }));
          }

          setRestoreStatus(null);
          setRestoreSummary({
            filterDesc,
            usersCount: targetUsers.length,
            st5Count: targetSt5.length,
            behaviorsCount: targetBeh.length,
            total: totalToRestore
          });
          triggerAlert(`นำเข้า/กู้คืนข้อมูลสำเร็จเรียบร้อย รวม ${totalToRestore} รายการ!`, 'success');
        } catch (err: any) {
          setRestoreStatus(null);
          triggerAlert('เกิดข้อผิดพลาดในการกู้คืนข้อมูล: ' + err.message, 'error');
        }
      },
      'danger'
    );
  };

  const handlePreview = () => {
    if (!inputText.trim()) {
      triggerAlert('กรุณาวางข้อมูลก่อน', 'error');
      return;
    }
    const lines = inputText.split('\n');
    const results = [];
    
    const isNum = (str) => !isNaN(str) && !isNaN(parseInt(str));
    
    lines.forEach(line => {
      const parts = line.trim().split(/\s+/);
      if (parts.length >= 10) {
        let role = 'student';
        let accountType = 'student';
        let isNewFormat = false;
        
        if (parts.length >= 12 && isNum(parts[parts.length - 5]) && isNum(parts[parts.length - 6]) && isNum(parts[parts.length - 7]) && 
            isNum(parts[parts.length - 8]) && isNum(parts[parts.length - 9]) && isNum(parts[parts.length - 10])) {
            isNewFormat = true;
        }

        if (isNewFormat) {
            accountType = parts.pop();
            role = parts.pop();
        }
        
        const password = parts.pop();
        const username = parts.pop();
        const total = parseInt(parts.pop()) || 0;
        const q5 = parseInt(parts.pop()) || 0;
        const q4 = parseInt(parts.pop()) || 0;
        const q3 = parseInt(parts.pop()) || 0;
        const q2 = parseInt(parts.pop()) || 0;
        const q1 = parseInt(parts.pop()) || 0;
        const riskLevel = parts.pop();
        const no = parts.shift();
        const name = parts.join(' ');
        
        results.push({
          no, name, riskLevel,
          answers: [q1, q2, q3, q4, q5],
          score: total,
          username, password, role, accountType
        });
      }
    });
    
    if (results.length === 0) {
      triggerAlert('ไม่พบรูปแบบข้อมูลที่ถูกต้อง โปรดตรวจสอบการคัดลอกอีกครั้ง', 'error');
    } else {
      setParsedData(results);
    }
  };

  const handleImport = async () => {
    if (parsedData.length === 0) return;
    triggerConfirm(`ยืนยันการนำเข้าข้อมูลนักเรียนจำนวน ${parsedData.length} รายการใช่หรือไม่?`, async () => {
      setIsImporting(true);
      try {
        const timestamp = Date.now();
        let successCount = 0;
        let overwriteCount = 0;
        let skipCount = 0;
        
        for (const student of parsedData) {
          const usernameKey = student.username.toLowerCase();
          
          const docRef = doc(db, 'artifacts', appId, 'public', 'data', 'users', usernameKey);
          const snap = await getDoc(docRef);
          
          let shouldImport = true;
          let isOverwrite = false;
          
          if (snap.exists()) {
             shouldImport = await new Promise((resolve) => {
                 setDuplicateCheck({ student, resolve });
             });
             setDuplicateCheck(null);
             if (shouldImport) isOverwrite = true;
          }
          
          if (!shouldImport) {
             skipCount++;
             continue;
          }
          
          // 1. Create User
          const userData = {
            username: usernameKey,
            password: student.password,
            name: student.name,
            accountType: student.accountType || 'student',
            role: student.role || 'student',
            affiliation: affiliation,
            status: 'approved',
            createdAt: timestamp
          };
          await setDoc(docRef, userData);
          syncToGoogleSheet('REGISTER', { username: usernameKey, ...userData });
          
          // 2. Create ST-5 Record
          const st5Obj = calculateST5(student.score);
          const st5Data = {
            uid: usernameKey,
            userId: usernameKey,
            userName: student.name,
            answers: student.answers,
            score: student.score,
            level: st5Obj.level,
            timestamp: timestamp,
            suggestion: ''
          };
          await addDoc(collection(db, 'artifacts', appId, 'public', 'data', 'st5'), st5Data);
          syncToGoogleSheet('ST5', st5Data);
          
          if (isOverwrite) overwriteCount++;
          else successCount++;
        }
        
        setImportSummary({
           total: parsedData.length,
           success: successCount,
           overwritten: overwriteCount,
           skipped: skipCount
        });
        
        setInputText('');
        setParsedData([]);
      } catch (err) {
        console.error("Import error:", err);
        triggerAlert('เกิดข้อผิดพลาดในการนำเข้า: ' + err.message, 'error');
      } finally {
        setIsImporting(false);
      }
    });
  };

  return (
    <>
    <div className="bg-white p-6 md:p-10 rounded-[2.5rem] shadow-sm border border-slate-100 max-w-5xl mx-auto">
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 mb-8 pb-6 border-b border-slate-100">
        <div className="flex items-center gap-4">
            <div className="w-14 h-14 bg-teal-100 rounded-2xl flex items-center justify-center text-teal-600 shadow-inner border-2 border-white shrink-0">
            <Database size={28} strokeWidth={2.5} />
            </div>
            <div>
            <h2 className="text-2xl font-black text-slate-800">จัดการข้อมูล (Import / Backup)</h2>
            <p className="text-slate-500 font-medium">นำเข้าข้อมูลจากตาราง PDF หรือ Excel และสำรอง/กู้คืนข้อมูลทั้งระบบ (JSON)</p>
            </div>
        </div>
        <div className="flex flex-wrap items-center gap-3">
            <button 
                onClick={handleFilteredBackup}
                disabled={isBackingUp}
                className="px-4 py-2.5 bg-gradient-to-r from-indigo-500 to-indigo-600 hover:from-indigo-600 hover:to-indigo-700 text-white font-bold rounded-xl flex items-center gap-2 shadow-sm transition disabled:opacity-50"
            >
                {isBackingUp ? <RefreshCw size={18} className="animate-spin" /> : <Download size={18} />}
                <span>ส่งออกสำรองข้อมูล (Backup)</span>
            </button>
            <label className="px-4 py-2.5 bg-slate-800 text-white border border-slate-700 hover:bg-slate-700 font-bold rounded-xl flex items-center gap-2 transition cursor-pointer shadow-sm">
                <Database size={18} /> 
                <span>นำเข้า/กู้คืนข้อมูล (Restore)</span>
                <input 
                    type="file" 
                    accept=".json" 
                    className="hidden" 
                    onChange={handleRestoreFileSelected}
                />
            </label>
        </div>
      </div>

      {/* Filtered Backup Criteria Selection Bar */}
      <div className="mb-8 p-5 bg-gradient-to-r from-indigo-50/70 via-slate-50 to-blue-50/50 rounded-2xl border border-indigo-100/80 space-y-3">
        <div className="flex items-center justify-between flex-wrap gap-2">
            <div className="flex items-center gap-2 text-indigo-900 font-bold text-sm">
                <Filter size={16} className="text-indigo-600" />
                <span>ตัวเลือกเงื่อนไขการส่งออกสำรองข้อมูล (Backup Filters):</span>
            </div>
            <span className="text-xs text-slate-500">
                สามารถเลือกเจาะจงเฉพาะโมเดล อำเภอ หรือพื้นที่เป้าหมายที่ต้องการสำรองข้อมูลได้
            </span>
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div>
                <label className="block text-xs font-bold text-slate-600 mb-1">โมเดล (Model)</label>
                <select 
                    value={backupModel}
                    onChange={(e) => {
                        setBackupModel(e.target.value);
                        setBackupArea('all');
                    }}
                    className="w-full bg-white border border-slate-200 text-slate-700 text-sm rounded-xl px-3 py-2 outline-none focus:border-indigo-400 font-medium transition"
                >
                    <option value="all">ทุกโมเดล (ทั้งหมด)</option>
                    {modelOptions.map(m => (
                        <option key={m} value={m}>{m}</option>
                    ))}
                </select>
            </div>
            <div>
                <label className="block text-xs font-bold text-slate-600 mb-1">อำเภอ (District)</label>
                <select 
                    value={backupDistrict}
                    onChange={(e) => {
                        setBackupDistrict(e.target.value);
                        setBackupArea('all');
                    }}
                    className="w-full bg-white border border-slate-200 text-slate-700 text-sm rounded-xl px-3 py-2 outline-none focus:border-indigo-400 font-medium transition"
                >
                    <option value="all">ทุกอำเภอ (ทั้งหมด)</option>
                    {districtOptions.map(d => (
                        <option key={d} value={d}>{d}</option>
                    ))}
                </select>
            </div>
            <div>
                <label className="block text-xs font-bold text-slate-600 mb-1">พื้นที่เป้าหมาย / สังกัด (Target Area)</label>
                <select 
                    value={backupArea}
                    onChange={(e) => setBackupArea(e.target.value)}
                    className="w-full bg-white border border-slate-200 text-slate-700 text-sm rounded-xl px-3 py-2 outline-none focus:border-indigo-400 font-medium transition"
                >
                    <option value="all">ทุกพื้นที่เป้าหมาย (ทั้งหมด)</option>
                    {availableBackupAreas.map(a => (
                        <option key={a} value={a}>{a}</option>
                    ))}
                </select>
            </div>
        </div>
      </div>
      
      <div className="space-y-6">
        <div className="bg-slate-50 p-6 rounded-3xl border border-slate-200">
          <label className="block text-slate-700 font-bold mb-2">1. เลือกสังกัด (โรงเรียน/ชุมชน) สำหรับนักเรียนกลุ่มนี้</label>
          <select 
            className="w-full md:w-1/2 p-4 rounded-xl border border-slate-200 focus:outline-none focus:ring-2 focus:ring-teal-400 bg-white"
            value={affiliation}
            onChange={(e) => setAffiliation(e.target.value)}
          >
            {getAffiliationOptions('student').map(opt => (
              <option key={opt} value={opt}>{opt}</option>
            ))}
          </select>
        </div>

        <div>
          <label className="block text-slate-700 font-bold mb-2">2. วางข้อความที่คัดลอกมาจากตาราง PDF หรือ Excel</label>
          <p className="text-sm text-slate-500 mb-4">รูปแบบที่รองรับ: ลำดับ | ชื่อ-สกุล | ความเสี่ยง | ข้อ 1 | ข้อ 2 | ข้อ 3 | ข้อ 4 | ข้อ 5 | รวม | Username | Password | (role) | (accountType)</p>
          <textarea
            className="w-full p-4 rounded-2xl border border-slate-200 focus:outline-none focus:ring-4 focus:ring-teal-500/20 focus:border-teal-400 font-mono text-sm h-64"
            placeholder="ตัวอย่าง:
1 นางสาวณัฐชา ประกวดแก้ว เครียดปานกลาง 2 1 2 1 1 7 Natcha 123456
2 นางสาวปิยพัทธ์ หวันตาหา เครียดน้อย 0 0 1 1 0 2 Piyaphat 123456"
            value={inputText}
            onChange={(e) => setInputText(e.target.value)}
          ></textarea>
        </div>
        
        <div className="flex justify-end gap-4">
          <button 
            onClick={() => { setInputText(''); setParsedData([]); }}
            className="px-6 py-3 rounded-xl font-bold text-slate-500 bg-slate-100 hover:bg-slate-200 transition"
          >
            ล้างข้อมูล
          </button>
          <button 
            onClick={handlePreview}
            className="px-6 py-3 rounded-xl font-bold text-white bg-slate-800 hover:bg-slate-700 shadow-md transition"
          >
            ตรวจสอบรูปแบบ (Preview)
          </button>
        </div>
        
        {parsedData.length > 0 && (
          <div className="mt-10 pt-8 border-t border-slate-100 animate-in fade-in">
            <h3 className="text-xl font-black text-slate-800 mb-4 flex items-center gap-2">
              <CheckCircle2 className="text-teal-500" /> ตรวจพบข้อมูล {parsedData.length} รายการ
            </h3>
            
            <div className="overflow-x-auto bg-white border border-slate-200 rounded-2xl mb-6 shadow-sm">
              <table className="w-full text-left text-sm whitespace-nowrap">
                <thead className="bg-slate-50 text-slate-600 font-bold border-b border-slate-200">
                  <tr>
                    <th className="p-3 pl-4">ชื่อ-สกุล</th>
                    <th className="p-3 text-center">Username</th>
                    <th className="p-3 text-center">Password</th>
                    <th className="p-3 text-center">Role</th>
                    <th className="p-3 text-center">AccountType</th>
                    <th className="p-3 text-center">คะแนนรวม</th>
                    <th className="p-3 text-center">ผลการประเมิน</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {parsedData.map((d, i) => (
                    <tr key={i} className="hover:bg-slate-50">
                      <td className="p-3 pl-4 text-slate-800 font-medium">{d.name}</td>
                      <td className="p-3 text-center text-slate-600 font-mono">{d.username}</td>
                      <td className="p-3 text-center text-slate-600 font-mono">{d.password}</td>
                      <td className="p-3 text-center text-slate-600 font-mono text-sm">{d.role}</td>
                      <td className="p-3 text-center text-slate-600 font-mono text-sm">{d.accountType}</td>
                      <td className="p-3 text-center font-bold text-slate-700">{d.score}</td>
                      <td className="p-3 text-center">
                        <span className="bg-slate-100 px-2 py-1 rounded text-xs font-bold text-slate-600">{d.riskLevel}</span>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            
            <button 
              onClick={handleImport}
              disabled={isImporting}
              className="w-full py-4 rounded-2xl font-bold text-white bg-gradient-to-r from-teal-400 to-emerald-400 hover:opacity-90 disabled:opacity-50 shadow-lg shadow-teal-200 transition text-lg"
            >
              {isImporting ? 'กำลังนำเข้าข้อมูล...' : `ยืนยันการนำเข้า ${parsedData.length} รายการ`}
            </button>
          </div>
        )}
      </div>
    </div>
    
    {/* Duplicate Confirmation Modal */}
    {duplicateCheck && (
        <div className="fixed inset-0 z-[200] flex items-center justify-center p-4 bg-slate-900/50 backdrop-blur-sm animate-in fade-in">
           <div className="bg-white p-6 md:p-8 rounded-[2rem] max-w-md w-full shadow-2xl border border-slate-100 text-center space-y-5 animate-in zoom-in-95">
              <div className="mx-auto w-16 h-16 bg-amber-100 text-amber-600 rounded-full flex items-center justify-center shadow-inner border-2 border-white mb-2">
                 <AlertCircle size={32} />
              </div>
              <h3 className="text-xl font-black text-slate-800">พบข้อมูลซ้ำซ้อน</h3>
              <p className="text-slate-600 text-sm">
                 ผู้ใช้: <span className="font-bold text-slate-800">{duplicateCheck.student.name}</span><br />
                 (Username: <span className="font-mono bg-slate-100 px-2 py-0.5 rounded text-slate-700">{duplicateCheck.student.username}</span>)<br />
                 มีอยู่ในระบบอยู่แล้ว คุณต้องการนำเข้าข้อมูลใหม่ไปทับข้อมูลเดิมหรือไม่?
              </p>
              <div className="flex gap-3 pt-4">
                 <button 
                    onClick={() => duplicateCheck.resolve(false)}
                    className="flex-1 py-3 bg-slate-100 text-slate-600 font-bold rounded-xl hover:bg-slate-200 transition"
                 >
                    ยกเลิก (ข้ามรายการนี้)
                 </button>
                 <button 
                    onClick={() => duplicateCheck.resolve(true)}
                    className="flex-1 py-3 bg-amber-500 text-white font-bold rounded-xl hover:bg-amber-600 shadow-md transition"
                 >
                    ยืนยัน (เขียนทับ)
                 </button>
              </div>
           </div>
        </div>
    )}

    {/* Import Summary Modal */}
    {importSummary && (
        <div className="fixed inset-0 z-[200] flex items-center justify-center p-4 bg-slate-900/50 backdrop-blur-sm animate-in fade-in">
           <div className="bg-white p-6 md:p-8 rounded-[2rem] max-w-md w-full shadow-2xl border border-slate-100 text-center space-y-5 animate-in zoom-in-95">
              <div className="mx-auto w-16 h-16 bg-teal-100 text-teal-600 rounded-full flex items-center justify-center shadow-inner border-2 border-white mb-2">
                 <CheckCircle2 size={32} />
              </div>
              <h3 className="text-xl font-black text-slate-800">สรุปผลการนำเข้าข้อมูล</h3>
              
              <div className="bg-slate-50 rounded-2xl p-4 space-y-3 text-left">
                  <div className="flex justify-between items-center text-sm">
                      <span className="text-slate-500 font-medium">รายการทั้งหมด</span>
                      <span className="font-bold text-slate-800">{importSummary.total}</span>
                  </div>
                  <div className="flex justify-between items-center text-sm border-t border-slate-200 pt-3">
                      <span className="text-teal-600 font-medium">นำเข้าใหม่สำเร็จ</span>
                      <span className="font-bold text-teal-600">{importSummary.success}</span>
                  </div>
                  <div className="flex justify-between items-center text-sm border-t border-slate-200 pt-3">
                      <span className="text-amber-600 font-medium">เขียนทับสำเร็จ</span>
                      <span className="font-bold text-amber-600">{importSummary.overwritten}</span>
                  </div>
                  <div className="flex justify-between items-center text-sm border-t border-slate-200 pt-3">
                      <span className="text-slate-500 font-medium">ข้ามรายการ</span>
                      <span className="font-bold text-slate-500">{importSummary.skipped}</span>
                  </div>
              </div>

              <div className="pt-2">
                 <button 
                    onClick={() => setImportSummary(null)}
                    className="w-full py-4 bg-slate-800 text-white font-bold rounded-xl hover:bg-slate-700 shadow-md transition"
                 >
                    ปิดหน้าต่าง
                 </button>
              </div>
           </div>
        </div>
    )}

    {/* Restore Progress Modal */}
    {restoreStatus && restoreStatus.isRestoring && (
        <div className="fixed inset-0 z-[200] flex items-center justify-center p-4 bg-slate-900/50 backdrop-blur-sm animate-in fade-in">
           <div className="bg-white p-6 md:p-8 rounded-[2rem] max-w-md w-full shadow-2xl border border-slate-100 text-center space-y-5 animate-in zoom-in-95">
              <div className="mx-auto w-16 h-16 bg-indigo-100 text-indigo-600 rounded-full flex items-center justify-center shadow-inner border-2 border-white mb-2">
                 <Database size={32} className="animate-bounce" />
              </div>
              <h3 className="text-xl font-black text-slate-800">
                  กำลังกู้คืนข้อมูล...
              </h3>
              <p className="text-sm text-slate-600">
                  {restoreStatus.message}
              </p>
              
              {restoreStatus.total > 0 && (
                  <div className="mt-4 w-full">
                      <div className="flex justify-between text-xs font-bold text-slate-500 mb-2 px-1">
                          <span>ความคืบหน้า</span>
                          <span className="text-indigo-600">{Math.round((restoreStatus.current / restoreStatus.total) * 100)}%</span>
                      </div>
                      <div className="w-full bg-slate-100 h-4 rounded-full overflow-hidden border border-slate-200">
                          <div 
                              className="bg-gradient-to-r from-indigo-400 to-purple-500 h-full rounded-full transition-all duration-300 shadow-sm" 
                              style={{ width: `${Math.min(100, (restoreStatus.current / restoreStatus.total) * 100)}%` }}
                          ></div>
                      </div>
                  </div>
              )}
           </div>
        </div>
    )}

    {/* Filtered Restore Selection Modal (After JSON is uploaded) */}
    {pendingRestore && (
        <div className="fixed inset-0 z-[200] flex items-center justify-center p-4 bg-slate-900/50 backdrop-blur-sm animate-in fade-in">
           <div className="bg-white p-6 md:p-8 rounded-[2.5rem] max-w-lg w-full shadow-2xl border border-slate-100 space-y-5 animate-in zoom-in-95">
              <div className="flex items-center gap-3 border-b border-slate-100 pb-4">
                  <div className="w-12 h-12 bg-indigo-100 text-indigo-600 rounded-2xl flex items-center justify-center shadow-inner">
                      <Database size={24} />
                  </div>
                  <div>
                      <h3 className="text-lg font-black text-slate-800">เลือกเงื่อนไขการนำเข้าข้อมูล (Restore Filters)</h3>
                      <p className="text-xs text-slate-500">เลือกกรองเฉพาะส่วนที่ต้องการนำเข้า หรือเลือกนำเข้าทั้งหมด</p>
                  </div>
              </div>

              {/* Data in File Summary */}
              <div className="bg-slate-50 p-4 rounded-2xl border border-slate-200/60 text-xs space-y-2">
                  <div className="font-bold text-slate-700 flex items-center justify-between">
                      <span>ข้อมูลที่พบในไฟล์ JSON:</span>
                      <span className="bg-indigo-100 text-indigo-700 px-2 py-0.5 rounded-full font-bold">
                          รวม {(pendingRestore.users?.length || 0) + (pendingRestore.st5?.length || 0) + (pendingRestore.behaviors?.length || 0)} รายการ
                      </span>
                  </div>
                  <div className="grid grid-cols-3 gap-2 pt-1 text-center font-medium">
                      <div className="bg-white p-2 rounded-xl border border-slate-100">
                          <span className="block text-slate-400 text-[10px]">ผู้ใช้งาน (Users)</span>
                          <span className="font-bold text-slate-700 text-sm">{pendingRestore.users?.length || 0}</span>
                      </div>
                      <div className="bg-white p-2 rounded-xl border border-slate-100">
                          <span className="block text-slate-400 text-[10px]">คัดกรอง ST-5</span>
                          <span className="font-bold text-teal-600 text-sm">{pendingRestore.st5?.length || 0}</span>
                      </div>
                      <div className="bg-white p-2 rounded-xl border border-slate-100">
                          <span className="block text-slate-400 text-[10px]">พฤติกรรม</span>
                          <span className="font-bold text-indigo-600 text-sm">{pendingRestore.behaviors?.length || 0}</span>
                      </div>
                  </div>
              </div>

              {/* Filter controls */}
              <div className="space-y-3">
                  <div>
                      <label className="block text-xs font-bold text-slate-700 mb-1">1. โมเดลเป้าหมายที่จะนำเข้า</label>
                      <select 
                          value={restoreFilterModel}
                          onChange={(e) => {
                              setRestoreFilterModel(e.target.value);
                              setRestoreFilterArea('all');
                          }}
                          className="w-full bg-slate-50 border border-slate-200 text-slate-700 text-sm rounded-xl px-3 py-2.5 outline-none focus:border-indigo-400 font-medium transition"
                      >
                          <option value="all">ทุกโมเดล (นำเข้าทั้งหมดที่มีในไฟล์)</option>
                          {modelOptions.map(m => (
                              <option key={m} value={m}>{m}</option>
                          ))}
                      </select>
                  </div>

                  <div>
                      <label className="block text-xs font-bold text-slate-700 mb-1">2. อำเภอเป้าหมายที่จะนำเข้า</label>
                      <select 
                          value={restoreFilterDistrict}
                          onChange={(e) => {
                              setRestoreFilterDistrict(e.target.value);
                              setRestoreFilterArea('all');
                          }}
                          className="w-full bg-slate-50 border border-slate-200 text-slate-700 text-sm rounded-xl px-3 py-2.5 outline-none focus:border-indigo-400 font-medium transition"
                      >
                          <option value="all">ทุกอำเภอ (นำเข้าทั้งหมดที่มีในไฟล์)</option>
                          {districtOptions.map(d => (
                              <option key={d} value={d}>{d}</option>
                          ))}
                      </select>
                  </div>

                  <div>
                      <label className="block text-xs font-bold text-slate-700 mb-1">3. พื้นที่เป้าหมาย / สังกัด ที่จะนำเข้า</label>
                      <select 
                          value={restoreFilterArea}
                          onChange={(e) => setRestoreFilterArea(e.target.value)}
                          className="w-full bg-slate-50 border border-slate-200 text-slate-700 text-sm rounded-xl px-3 py-2.5 outline-none focus:border-indigo-400 font-medium transition"
                      >
                          <option value="all">ทุกพื้นที่เป้าหมาย (นำเข้าทั้งหมดที่มีในไฟล์)</option>
                          {[...schoolOptions, ...communityOptions].filter(aff => {
                              const meta = getAreaMetadata(aff);
                              if (restoreFilterModel !== 'all' && meta.model !== restoreFilterModel) return false;
                              if (restoreFilterDistrict !== 'all' && meta.district !== restoreFilterDistrict) return false;
                              return true;
                          }).map(a => (
                              <option key={a} value={a}>{a}</option>
                          ))}
                      </select>
                  </div>
              </div>

              {/* Action Buttons */}
              <div className="flex items-center gap-3 pt-2">
                  <button 
                      onClick={() => setPendingRestore(null)}
                      className="w-1/2 py-3 bg-slate-100 hover:bg-slate-200 text-slate-700 font-bold rounded-xl transition text-sm"
                  >
                      ยกเลิก
                  </button>
                  <button 
                      onClick={executeRestore}
                      className="w-1/2 py-3 bg-indigo-600 hover:bg-indigo-700 text-white font-bold rounded-xl shadow-md transition text-sm flex items-center justify-center gap-2"
                  >
                      <CheckCircle2 size={16} /> ยืนยันการนำเข้า
                  </button>
              </div>
           </div>
        </div>
    )}

    {/* Export Backup Summary Modal */}
    {backupSummary && (
        <div className="fixed inset-0 z-[200] flex items-center justify-center p-4 bg-slate-900/50 backdrop-blur-sm animate-in fade-in">
           <div className="bg-white p-6 md:p-8 rounded-[2rem] max-w-md w-full shadow-2xl border border-slate-100 text-center space-y-5 animate-in zoom-in-95">
              <div className="mx-auto w-16 h-16 bg-teal-100 text-teal-600 rounded-full flex items-center justify-center shadow-inner border-2 border-white mb-2">
                 <CheckCircle2 size={32} />
              </div>
              <div>
                  <h3 className="text-xl font-black text-slate-800">สรุปการสำรองข้อมูล (Export Summary)</h3>
                  <p className="text-xs text-slate-500 mt-1">{backupSummary.filterDesc}</p>
              </div>

              <div className="bg-slate-50 rounded-2xl p-4 space-y-2.5 text-left border border-slate-100 text-sm">
                  <div className="flex justify-between items-center text-slate-600">
                      <span>ผู้ใช้งาน (Users)</span>
                      <span className="font-bold text-slate-800">{backupSummary.usersCount} คน</span>
                  </div>
                  <div className="flex justify-between items-center text-teal-600 border-t border-slate-200/80 pt-2">
                      <span>ประเมิน ST-5</span>
                      <span className="font-bold">{backupSummary.st5Count} ครั้ง</span>
                  </div>
                  <div className="flex justify-between items-center text-indigo-600 border-t border-slate-200/80 pt-2">
                      <span>แบบประเมินพฤติกรรม</span>
                      <span className="font-bold">{backupSummary.behaviorsCount} ครั้ง</span>
                  </div>
                  <div className="flex justify-between items-center text-slate-800 font-black border-t-2 border-slate-200 pt-2 text-base">
                      <span>รวมทั้งหมดที่ส่งออก</span>
                      <span className="text-indigo-600">{backupSummary.total} รายการ</span>
                  </div>
              </div>

              <button 
                  onClick={() => setBackupSummary(null)}
                  className="w-full py-3.5 bg-slate-800 text-white font-bold rounded-xl hover:bg-slate-700 shadow-md transition"
              >
                  เรียบร้อย
              </button>
           </div>
        </div>
    )}

    {/* Restore Import Summary Modal */}
    {restoreSummary && (
        <div className="fixed inset-0 z-[200] flex items-center justify-center p-4 bg-slate-900/50 backdrop-blur-sm animate-in fade-in">
           <div className="bg-white p-6 md:p-8 rounded-[2rem] max-w-md w-full shadow-2xl border border-slate-100 text-center space-y-5 animate-in zoom-in-95">
              <div className="mx-auto w-16 h-16 bg-indigo-100 text-indigo-600 rounded-full flex items-center justify-center shadow-inner border-2 border-white mb-2">
                 <CheckCircle2 size={32} />
              </div>
              <div>
                  <h3 className="text-xl font-black text-slate-800">สรุปผลการนำเข้าข้อมูล (Import Summary)</h3>
                  <p className="text-xs text-slate-500 mt-1">{restoreSummary.filterDesc}</p>
              </div>

              <div className="bg-slate-50 rounded-2xl p-4 space-y-2.5 text-left border border-slate-100 text-sm">
                  <div className="flex justify-between items-center text-slate-600">
                      <span>ผู้ใช้งาน (Users) ที่นำเข้า</span>
                      <span className="font-bold text-slate-800">{restoreSummary.usersCount} คน</span>
                  </div>
                  <div className="flex justify-between items-center text-teal-600 border-t border-slate-200/80 pt-2">
                      <span>ประเมิน ST-5 ที่นำเข้า</span>
                      <span className="font-bold">{restoreSummary.st5Count} ครั้ง</span>
                  </div>
                  <div className="flex justify-between items-center text-indigo-600 border-t border-slate-200/80 pt-2">
                      <span>แบบประเมินพฤติกรรมที่นำเข้า</span>
                      <span className="font-bold">{restoreSummary.behaviorsCount} ครั้ง</span>
                  </div>
                  <div className="flex justify-between items-center text-slate-800 font-black border-t-2 border-slate-200 pt-2 text-base">
                      <span>รวมนำเข้าสำเร็จทั้งหมด</span>
                      <span className="text-teal-600">{restoreSummary.total} รายการ</span>
                  </div>
              </div>

              <button 
                  onClick={() => setRestoreSummary(null)}
                  className="w-full py-3.5 bg-slate-800 text-white font-bold rounded-xl hover:bg-slate-700 shadow-md transition"
              >
                  ปิดหน้าต่าง
              </button>
           </div>
        </div>
    )}
    </>
  );
}

// ==========================================
// 📊 SUPERADMIN BEHAVIOR REPORT DASHBOARD (รายงานรายละเอียดข้อมูลการประเมินพฤติกรรม เชิงบวก - เชิงลบ)
// ==========================================
function SuperAdminBehaviorReportDashboard({ users, st5Data, behaviorData, profile, triggerAlert, triggerConfirm }) {
  const [subView, setSubView] = useState<'records' | 'students' | 'categories' | 'affiliations'>('records');
  const [selectedAffiliation, setSelectedAffiliation] = useState<string>('all');
  const [selectedModel, setSelectedModel] = useState<string>('all');
  const [selectedDistrict, setSelectedDistrict] = useState<string>('all');
  const [behaviorTypeFilter, setBehaviorTypeFilter] = useState<string>('all'); // 'all', 'has_positive', 'has_negative', 'positive_only', 'negative_dominant', 'both'
  const [specificItemFilter, setSpecificItemFilter] = useState<string>('all');
  const [roundFilter, setRoundFilter] = useState<string>('all'); // 'all', 'latest', '1', '2', '3+'
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [currentPage, setCurrentPage] = useState<number>(1);
  const [pageSize, setPageSize] = useState<number>(25);

  // Modal สำหรับเจาะลึกรายละเอียดรายบุคคล / รายครั้ง
  const [inspectingStudentId, setInspectingStudentId] = useState<string | null>(null);
  const [inspectingRecordId, setInspectingRecordId] = useState<string | null>(null);

  useEffect(() => {
    setCurrentPage(1);
  }, [subView, selectedAffiliation, selectedModel, selectedDistrict, behaviorTypeFilter, specificItemFilter, roundFilter, searchQuery, pageSize]);

  const getSafeTimestamp = (t: any): number => {
    if (!t) return 0;
    if (typeof t === 'number') return t;
    if (t?.toMillis && typeof t.toMillis === 'function') return t.toMillis();
    if (t?.seconds) return t.seconds * 1000;
    const d = new Date(t).getTime();
    return isNaN(d) ? 0 : d;
  };

  const matchAffiliation = (studentAff: any, targetAff?: any) => {
    if (!targetAff || targetAff === 'all') return true;
    if (!studentAff) return false;
    const targetStr = (Array.isArray(targetAff) ? targetAff.join(',') : String(targetAff || '')).trim().toLowerCase();
    if (!targetStr || targetStr === 'all') return true;
    const studentList: string[] = Array.isArray(studentAff)
      ? studentAff.map(a => String(a || '').trim().toLowerCase())
      : String(studentAff || '').split(',').map(a => a.trim().toLowerCase());
    const targetList: string[] = targetStr.split(',').map(a => a.trim()).filter(Boolean);
    return studentList.some(s => targetList.some(t => s === t || s.includes(t) || t.includes(s)));
  };

  // สกัดรายการพฤติกรรมเชิงบวกและเชิงลบอย่างปลอดภัย รองรับทั้ง object selections และ string
  const extractSelections = (beh: any): { desirable: string[]; undesirable: string[] } => {
    let des: string[] = [];
    let und: string[] = [];

    if (Array.isArray(beh?.selections?.desirable)) {
      des = beh.selections.desirable.filter(Boolean);
    } else if (typeof beh?.desirable === 'string' && beh.desirable.trim()) {
      des = beh.desirable.split(',').map((s: string) => s.trim()).filter(Boolean);
    }

    if (Array.isArray(beh?.selections?.undesirable)) {
      und = beh.selections.undesirable.filter(Boolean);
    } else if (typeof beh?.undesirable === 'string' && beh.undesirable.trim()) {
      und = beh.undesirable.split(',').map((s: string) => s.trim()).filter(Boolean);
    }

    return { desirable: des, undesirable: und };
  };

  // รวมรายการหัวข้อพฤติกรรมทั้งหมดจากโครงสร้าง behaviors
  const allDesirableItems = useMemo(() => {
    return behaviors.desirable.flatMap(c => c.items.map(item => ({ category: c.cat, item })));
  }, []);

  const allUndesirableItems = useMemo(() => {
    return behaviors.undesirable.flatMap(c => c.items.map(item => ({ category: c.cat, item })));
  }, []);

  // กรองรายชื่อผู้เรียนตามสิทธิ์ของ Superadmin
  const displayUsers = useMemo(() => {
    if (profile.id === 'rung' || profile.role === 'superadmin') {
      if (profile.id === 'rung' || !profile.affiliation || profile.affiliation === 'all') return users;
      return users;
    }
    return users.filter((u: any) =>
      Array.isArray(profile.affiliation)
        ? profile.affiliation.includes(u.affiliation)
        : u.affiliation === profile.affiliation
    );
  }, [users, profile]);

  const studentUsers = useMemo(() => {
    return displayUsers.filter((u: any) => ['student', 'community', 'teacher'].includes(u.accountType) || u.role === 'user');
  }, [displayUsers]);

  const availableAffiliations = useMemo(() => {
    const set = new Set<string>();
    studentUsers.forEach((u: any) => {
      if (Array.isArray(u.affiliation)) {
        u.affiliation.forEach((sub: any) => { if (sub && String(sub).trim()) set.add(String(sub).trim()); });
      } else if (typeof u.affiliation === 'string') {
        u.affiliation.split(',').forEach((sub: string) => { if (sub.trim()) set.add(sub.trim()); });
      }
    });
    return Array.from(set).sort((a, b) => a.localeCompare(b, 'th'));
  }, [studentUsers]);

  // ลบประวัติการประเมินพฤติกรรม (เฉพาะ Superadmin)
  const handleDeleteBehaviorRecord = (record: any) => {
    if (!triggerConfirm) return;
    triggerConfirm(`ยืนยันการลบข้อมูลการประเมินพฤติกรรมของ "${record.studentName}" (ครั้งที่ ${record.roundNumber}) หรือไม่?`, async () => {
      await deleteDoc(doc(db, 'artifacts', appId, 'public', 'data', 'behaviors', record.id));
      syncToGoogleSheet('DELETE_BEHAVIOR', { targetName: record.rawStudentName || record.studentName, timestamp: record.timestamp });
      if (triggerAlert) triggerAlert('ลบรายการประเมินพฤติกรรมเรียบร้อยแล้วค่ะ', 'success');
      if (inspectingRecordId === record.id) setInspectingRecordId(null);
    }, 'danger');
  };

  // ประมวลผลข้อมูลพฤติกรรมทั้งหมด เชื่อมโยงกับผู้เรียนและรอบ ST-5
  const processedData = useMemo(() => {
    const userMap = new Map<string, any>();
    const nameMap = new Map<string, any>();
    studentUsers.forEach((u: any) => {
      userMap.set(String(u.id), u);
      if (u.rawName) nameMap.set(String(u.rawName).trim(), u);
      if (u.name) nameMap.set(String(u.name).trim(), u);
    });

    // จัดกลุ่ม behaviorData ตามผู้เรียน เพื่อคำนวณครั้งที่ประเมิน (Round 1, 2, 3...)
    const groupedByStudent = new Map<string, any[]>();

    behaviorData.forEach((beh: any) => {
      const rawUid = beh.targetUid || beh.uid || beh.userId || '';
      let matchedUser = userMap.get(String(rawUid));
      if (!matchedUser && (beh.rawTargetName || beh.targetName)) {
        matchedUser = nameMap.get(String(beh.rawTargetName || beh.targetName).trim());
      }
      // หากเป็น Admin ระดับสถานศึกษา ให้แสดงเฉพาะประวัติพฤติกรรมของผู้เรียนในสังกัดตนเอง
      if (profile.role === 'admin' && !matchedUser) {
        return;
      }
      const studentKey = matchedUser ? String(matchedUser.id) : (String(rawUid) || String(beh.rawTargetName || beh.targetName || 'unknown'));
      if (!groupedByStudent.has(studentKey)) {
        groupedByStudent.set(studentKey, []);
      }
      groupedByStudent.get(studentKey)!.push({ beh, matchedUser });
    });

    const allRecords: any[] = [];
    const studentProfiles: any[] = [];

    groupedByStudent.forEach((entries, studentKey) => {
      // เรียงตามเวลาเก่า -> ใหม่ เพื่อระบุครั้งที่ 1, 2, 3...
      const sorted = [...entries].sort((a, b) => getSafeTimestamp(a.beh.timestamp) - getSafeTimestamp(b.beh.timestamp));
      const totalRounds = sorted.length;
      const sampleUser = sorted[0]?.matchedUser;
      const studentName = sampleUser?.name || sorted[0]?.beh?.targetName || studentKey;
      const rawStudentName = sampleUser?.rawName || sampleUser?.name || sorted[0]?.beh?.rawTargetName || sorted[0]?.beh?.targetName || studentKey;
      const studentAff = sampleUser?.affiliation || 'ไม่ระบุสังกัด';
      const areaMeta = getAreaMetadata(Array.isArray(studentAff) ? studentAff[0] : String(studentAff));

      // ดึงประวัติ ST-5 ของนักเรียนคนนี้ (เก่า -> ใหม่)
      const userSt5 = st5Data
        .filter((s: any) => String(s.uid || s.userId) === studentKey || ((s.rawUserName || s.userName) && (s.rawUserName || s.userName) === rawStudentName))
        .sort((a: any, b: any) => getSafeTimestamp(a.timestamp) - getSafeTimestamp(b.timestamp));

      const latestSt5 = userSt5.length > 0 ? userSt5[userSt5.length - 1] : null;
      const latestSt5Score = latestSt5 ? Number(latestSt5.score) || 0 : null;
      const latestSt5Status = latestSt5Score !== null ? calculateST5(latestSt5Score) : null;

      let studentTotalDes = 0;
      let studentTotalUnd = 0;
      const uniqueDesSet = new Set<string>();
      const uniqueUndSet = new Set<string>();

      const studentRoundRecords: any[] = [];

      sorted.forEach(({ beh }, idx) => {
        const roundNumber = idx + 1;
        const isFirst = idx === 0;
        const isLatest = idx === totalRounds - 1;
        const ts = getSafeTimestamp(beh.timestamp);
        const { desirable, undesirable } = extractSelections(beh);

        studentTotalDes += desirable.length;
        studentTotalUnd += undesirable.length;
        desirable.forEach(item => uniqueDesSet.add(item));
        undesirable.forEach(item => uniqueUndSet.add(item));

        // หา ST-5 ที่อ้างอิงกับรอบนี้
        let linkedSt5: any = null;
        let linkedSt5RoundNum: number | null = null;
        if (beh.st5RoundId) {
          const foundIdx = userSt5.findIndex((s: any) => s.id === beh.st5RoundId);
          if (foundIdx !== -1) {
            linkedSt5 = userSt5[foundIdx];
            linkedSt5RoundNum = foundIdx + 1;
          }
        }
        if (!linkedSt5 && userSt5.length > 0) {
          // หารอบ ST-5 ที่เวลาใกล้เคียงที่สุดหรือเกิดก่อนหน้า
          const priorSt5 = userSt5.filter((s: any) => getSafeTimestamp(s.timestamp) <= ts + 86400000);
          if (priorSt5.length > 0) {
            linkedSt5 = priorSt5[priorSt5.length - 1];
            linkedSt5RoundNum = userSt5.indexOf(linkedSt5) + 1;
          } else {
            linkedSt5 = userSt5[userSt5.length - 1];
            linkedSt5RoundNum = userSt5.length;
          }
        }

        const linkedSt5Score = linkedSt5 ? (Number(linkedSt5.score) || 0) : null;
        const linkedSt5Status = linkedSt5Score !== null ? calculateST5(linkedSt5Score) : null;

        const netBalance = desirable.length - undesirable.length;

        const recordObj = {
          id: beh.id || `${studentKey}-beh-${roundNumber}`,
          studentId: studentKey,
          studentName,
          rawStudentName,
          student: sampleUser || { id: studentKey, name: studentName, rawName: rawStudentName, affiliation: studentAff, accountType: 'student' },
          affiliation: displayAffiliation(studentAff) || 'ไม่ระบุสังกัด',
          model: areaMeta.model,
          district: areaMeta.district,
          roundNumber,
          totalRounds,
          isFirst,
          isLatest,
          timestamp: ts,
          desirable,
          undesirable,
          desCount: desirable.length,
          undCount: undesirable.length,
          netBalance,
          linkedSt5Score,
          linkedSt5Status,
          linkedSt5RoundNum,
          st5RoundId: beh.st5RoundId || ''
        };

        allRecords.push(recordObj);
        studentRoundRecords.push(recordObj);
      });

      const firstRec = studentRoundRecords[0];
      const latestRec = studentRoundRecords[studentRoundRecords.length - 1];
      const desDiff = totalRounds > 1 ? (latestRec.desCount - firstRec.desCount) : 0;
      const undDiff = totalRounds > 1 ? (latestRec.undCount - firstRec.undCount) : 0;

      studentProfiles.push({
        studentId: studentKey,
        studentName,
        rawStudentName,
        student: sampleUser || { id: studentKey, name: studentName, rawName: rawStudentName, affiliation: studentAff, accountType: 'student' },
        affiliation: displayAffiliation(studentAff) || 'ไม่ระบุสังกัด',
        model: areaMeta.model,
        district: areaMeta.district,
        totalAssessments: totalRounds,
        totalDesirableCount: studentTotalDes,
        totalUndesirableCount: studentTotalUnd,
        uniqueDesirable: Array.from(uniqueDesSet),
        uniqueUndesirable: Array.from(uniqueUndSet),
        latestRecord: latestRec,
        firstRecord: firstRec,
        desDiff,
        undDiff,
        latestSt5Score,
        latestSt5Status,
        records: studentRoundRecords
      });
    });

    // เรียง allRecords จากเวลาล่าสุด -> เก่าสุด
    allRecords.sort((a, b) => b.timestamp - a.timestamp);
    // เรียง studentProfiles ตามจำนวนครั้งที่ประเมิน หรือความเสี่ยง
    studentProfiles.sort((a, b) => b.latestRecord.timestamp - a.latestRecord.timestamp);

    return { allRecords, studentProfiles };
  }, [studentUsers, behaviorData, st5Data]);

  // ฟังก์ชันตรวจสอบการผ่านเกณฑ์ฟิลเตอร์พื้นที่และคำค้นหา
  const matchesAreaAndSearch = (item: any, checkItems: string[] = []) => {
    if (selectedAffiliation !== 'all' && !matchAffiliation(item.affiliation, selectedAffiliation)) return false;
    if (selectedModel !== 'all' && item.model !== selectedModel) return false;
    if (selectedDistrict !== 'all' && item.district !== selectedDistrict) return false;

    if (searchQuery.trim()) {
      const q = searchQuery.toLowerCase().trim();
      const matchName = (item.studentName && String(item.studentName).toLowerCase().includes(q)) || (item.rawStudentName && String(item.rawStudentName).toLowerCase().includes(q));
      const matchId = item.studentId && String(item.studentId).toLowerCase().includes(q);
      const matchAff = item.affiliation && String(item.affiliation).toLowerCase().includes(q);
      const matchBehItem = checkItems.some(b => String(b).toLowerCase().includes(q));
      if (!matchName && !matchId && !matchAff && !matchBehItem) return false;
    }
    return true;
  };

  // กรองรายการประเมินรายครั้ง (Filtered Records)
  const filteredRecords = useMemo(() => {
    return processedData.allRecords.filter(rec => {
      if (!matchesAreaAndSearch(rec, [...rec.desirable, ...rec.undesirable])) return false;

      // กรองตามรอบการประเมิน
      if (roundFilter === 'latest' && !rec.isLatest) return false;
      if (roundFilter === '1' && rec.roundNumber !== 1) return false;
      if (roundFilter === '2' && rec.roundNumber !== 2) return false;
      if (roundFilter === '3+' && rec.roundNumber < 3) return false;

      // กรองตามประเภทผลประเมินพฤติกรรม
      if (behaviorTypeFilter === 'has_positive' && rec.desCount === 0) return false;
      if (behaviorTypeFilter === 'has_negative' && rec.undCount === 0) return false;
      if (behaviorTypeFilter === 'positive_only' && (rec.desCount === 0 || rec.undCount > 0)) return false;
      if (behaviorTypeFilter === 'negative_dominant' && rec.undCount <= rec.desCount) return false;
      if (behaviorTypeFilter === 'both' && (rec.desCount === 0 || rec.undCount === 0)) return false;

      // กรองตามหัวข้อพฤติกรรมย่อย
      if (specificItemFilter !== 'all') {
        const hasItem = rec.desirable.includes(specificItemFilter) || rec.undesirable.includes(specificItemFilter);
        if (!hasItem) return false;
      }

      return true;
    });
  }, [processedData.allRecords, selectedAffiliation, selectedModel, selectedDistrict, roundFilter, behaviorTypeFilter, specificItemFilter, searchQuery]);

  // กรองโปรไฟล์รายบุคคล (Filtered Student Profiles)
  const filteredStudents = useMemo(() => {
    return processedData.studentProfiles.filter(sp => {
      if (!matchesAreaAndSearch(sp, [...sp.uniqueDesirable, ...sp.uniqueUndesirable])) return false;

      if (roundFilter === '1' && sp.totalAssessments !== 1) return false;
      if (roundFilter === '2' && sp.totalAssessments !== 2) return false;
      if (roundFilter === '3+' && sp.totalAssessments < 3) return false;

      if (behaviorTypeFilter === 'has_positive' && sp.totalDesirableCount === 0) return false;
      if (behaviorTypeFilter === 'has_negative' && sp.totalUndesirableCount === 0) return false;
      if (behaviorTypeFilter === 'positive_only' && (sp.totalDesirableCount === 0 || sp.totalUndesirableCount > 0)) return false;
      if (behaviorTypeFilter === 'negative_dominant' && sp.totalUndesirableCount <= sp.totalDesirableCount) return false;
      if (behaviorTypeFilter === 'both' && (sp.totalDesirableCount === 0 || sp.totalUndesirableCount === 0)) return false;

      if (specificItemFilter !== 'all') {
        const hasItem = sp.uniqueDesirable.includes(specificItemFilter) || sp.uniqueUndesirable.includes(specificItemFilter);
        if (!hasItem) return false;
      }

      return true;
    });
  }, [processedData.studentProfiles, selectedAffiliation, selectedModel, selectedDistrict, roundFilter, behaviorTypeFilter, specificItemFilter, searchQuery]);

  // คำนวณสถิติภาพรวม KPIs และความถี่รายหมวดหมู่จากข้อมูลที่กรองแล้ว
  const analyticsStats = useMemo(() => {
    const records = filteredRecords;
    const uniqueStudentIds = new Set(records.map(r => r.studentId));
    let totalDesItems = 0;
    let totalUndItems = 0;
    let recordsWithDes = 0;
    let recordsWithUnd = 0;
    const studentsWithUndSet = new Set<string>();
    const studentsWithDesSet = new Set<string>();

    const desItemFreq: Record<string, { count: number; students: Set<string>; category: string }> = {};
    const undItemFreq: Record<string, { count: number; students: Set<string>; category: string }> = {};

    allDesirableItems.forEach(({ category, item }) => {
      desItemFreq[item] = { count: 0, students: new Set(), category };
    });
    allUndesirableItems.forEach(({ category, item }) => {
      undItemFreq[item] = { count: 0, students: new Set(), category };
    });

    records.forEach(rec => {
      if (rec.desCount > 0) {
        recordsWithDes++;
        studentsWithDesSet.add(rec.studentId);
      }
      if (rec.undCount > 0) {
        recordsWithUnd++;
        studentsWithUndSet.add(rec.studentId);
      }
      totalDesItems += rec.desCount;
      totalUndItems += rec.undCount;

      rec.desirable.forEach((item: string) => {
        if (!desItemFreq[item]) desItemFreq[item] = { count: 0, students: new Set(), category: 'อื่นๆ' };
        desItemFreq[item].count++;
        desItemFreq[item].students.add(rec.studentId);
      });

      rec.undesirable.forEach((item: string) => {
        const normalized = item === 'ภาวะซึมเศร้าและวิตกกังวล' ? 'ภาวะซึมเครียดและวิตกกังวล' : item;
        if (!undItemFreq[normalized]) undItemFreq[normalized] = { count: 0, students: new Set(), category: 'อื่นๆ' };
        undItemFreq[normalized].count++;
        undItemFreq[normalized].students.add(rec.studentId);
      });
    });

    const desRanking = Object.entries(desItemFreq)
      .map(([item, data]) => ({
        item,
        category: data.category,
        count: data.count,
        studentCount: data.students.size,
        pctStudents: uniqueStudentIds.size > 0 ? Math.round((data.students.size / uniqueStudentIds.size) * 100) : 0
      }))
      .sort((a, b) => b.count - a.count);

    const undRanking = Object.entries(undItemFreq)
      .map(([item, data]) => ({
        item,
        category: data.category,
        count: data.count,
        studentCount: data.students.size,
        pctStudents: uniqueStudentIds.size > 0 ? Math.round((data.students.size / uniqueStudentIds.size) * 100) : 0
      }))
      .sort((a, b) => b.count - a.count);

    const totalItemsCombined = totalDesItems + totalUndItems;
    const positiveRatio = totalItemsCombined > 0 ? Math.round((totalDesItems / totalItemsCombined) * 100) : 0;
    const negativeRatio = totalItemsCombined > 0 ? 100 - positiveRatio : 0;

    return {
      totalRecords: records.length,
      uniqueStudentsCount: uniqueStudentIds.size,
      totalDesItems,
      totalUndItems,
      recordsWithDes,
      recordsWithUnd,
      studentsWithDesCount: studentsWithDesSet.size,
      studentsWithUndCount: studentsWithUndSet.size,
      avgDesPerRecord: records.length > 0 ? (totalDesItems / records.length).toFixed(1) : '0.0',
      avgUndPerRecord: records.length > 0 ? (totalUndItems / records.length).toFixed(1) : '0.0',
      topDesirable: desRanking[0]?.count > 0 ? desRanking[0] : null,
      topUndesirable: undRanking[0]?.count > 0 ? undRanking[0] : null,
      desRanking,
      undRanking,
      positiveRatio,
      negativeRatio
    };
  }, [filteredRecords, allDesirableItems, allUndesirableItems]);

  // สรุปข้อมูลแยกตามสังกัด (Affiliation Breakdown)
  const affiliationStats = useMemo(() => {
    return availableAffiliations
      .filter(aff => {
        const meta = getAreaMetadata(aff);
        if (selectedModel !== 'all' && meta.model !== selectedModel) return false;
        if (selectedDistrict !== 'all' && meta.district !== selectedDistrict) return false;
        if (selectedAffiliation !== 'all' && !matchAffiliation(aff, selectedAffiliation)) return false;
        return true;
      })
      .map(aff => {
        const meta = getAreaMetadata(aff);
        const studentsInAff = studentUsers.filter((u: any) => matchAffiliation(u.affiliation, aff));
        const recordsInAff = processedData.allRecords.filter(r => matchAffiliation(r.affiliation, aff));
        const evaluatedStudentsSet = new Set(recordsInAff.map(r => r.studentId));
        const riskStudentsSet = new Set(recordsInAff.filter(r => r.undCount > 0).map(r => r.studentId));

        let desSum = 0;
        let undSum = 0;
        const desCounter: Record<string, number> = {};
        const undCounter: Record<string, number> = {};

        recordsInAff.forEach(r => {
          desSum += r.desCount;
          undSum += r.undCount;
          r.desirable.forEach((d: string) => { desCounter[d] = (desCounter[d] || 0) + 1; });
          r.undesirable.forEach((u: string) => { undCounter[u] = (undCounter[u] || 0) + 1; });
        });

        const topDes = Object.entries(desCounter).sort((a, b) => b[1] - a[1])[0];
        const topUnd = Object.entries(undCounter).sort((a, b) => b[1] - a[1])[0];
        const totalCombined = desSum + undSum;
        const posPct = totalCombined > 0 ? Math.round((desSum / totalCombined) * 100) : 0;

        return {
          affiliation: aff,
          model: meta.model,
          district: meta.district,
          totalStudents: studentsInAff.length,
          evaluatedStudents: evaluatedStudentsSet.size,
          coveragePct: studentsInAff.length > 0 ? Math.round((evaluatedStudentsSet.size / studentsInAff.length) * 100) : 0,
          totalAssessments: recordsInAff.length,
          desSum,
          undSum,
          riskStudentsCount: riskStudentsSet.size,
          posPct,
          topDesirable: topDes ? `${topDes[0]} (${topDes[1]})` : '-',
          topUndesirable: topUnd ? `${topUnd[0]} (${topUnd[1]})` : '-'
        };
      })
      .sort((a, b) => b.totalAssessments - a.totalAssessments);
  }, [availableAffiliations, selectedModel, selectedDistrict, selectedAffiliation, studentUsers, processedData.allRecords]);

  // Pagination สำหรับตาราง Records หรือ Students
  const activeDataset = subView === 'records' ? filteredRecords : subView === 'students' ? filteredStudents : [];
  const totalCount = activeDataset.length;
  const totalPages = Math.max(1, Math.ceil(totalCount / pageSize));
  const safeCurrentPage = Math.min(Math.max(1, currentPage), totalPages);

  const paginatedDataset = useMemo(() => {
    if (pageSize >= 99999) return activeDataset;
    const start = (safeCurrentPage - 1) * pageSize;
    return activeDataset.slice(start, start + pageSize);
  }, [activeDataset, safeCurrentPage, pageSize]);

  const isFilterActive =
    selectedAffiliation !== 'all' ||
    selectedModel !== 'all' ||
    selectedDistrict !== 'all' ||
    behaviorTypeFilter !== 'all' ||
    specificItemFilter !== 'all' ||
    roundFilter !== 'all' ||
    searchQuery.trim() !== '';

  const handleResetFilters = () => {
    setSelectedAffiliation('all');
    setSelectedModel('all');
    setSelectedDistrict('all');
    setBehaviorTypeFilter('all');
    setSpecificItemFilter('all');
    setRoundFilter('all');
    setSearchQuery('');
    setCurrentPage(1);
  };

  // ส่งออกข้อมูลรายละเอียดการประเมินพฤติกรรมเป็นไฟล์ CSV (รองรับภาษาไทย Excel UTF-8 BOM)
  const handleExportCSV = () => {
    if (filteredRecords.length === 0) {
      if (triggerAlert) triggerAlert('ไม่มีข้อมูลตามเงื่อนไขตัวกรองสำหรับส่งออก CSV', 'error');
      return;
    }

    const headers = [
      'ลำดับ',
      'วันที่ประเมิน',
      'เวลา',
      'รหัสผู้ใช้งาน',
      'ชื่อ-นามสกุล',
      'สังกัด/สถานศึกษา/ชุมชน',
      'โมเดล',
      'อำเภอ',
      'ครั้งที่ประเมินพฤติกรรม',
      'จำนวนครั้งที่ประเมินรวม',
      'จำนวนพฤติกรรมเชิงบวก (ข้อ)',
      'รายละเอียดพฤติกรรมเชิงบวก (พึงประสงค์)',
      'จำนวนพฤติกรรมเชิงลบ (ข้อ)',
      'รายละเอียดพฤติกรรมเชิงลบ (เฝ้าระวัง)',
      'ดุลพฤติกรรมสุทธิ (บวก-ลบ)',
      'คะแนน ST-5 อ้างอิง',
      'ระดับความเครียด ST-5'
    ];

    const escapeCsv = (val: any) => {
      const str = String(val ?? '').replace(/"/g, '""');
      return `"${str}"`;
    };

    const rows = filteredRecords.map((rec, index) => {
      const d = rec.timestamp ? new Date(rec.timestamp) : null;
      const dateStr = d ? d.toLocaleDateString('th-TH') : '-';
      const timeStr = d ? d.toLocaleTimeString('th-TH', { hour: '2-digit', minute: '2-digit' }) : '-';
      return [
        index + 1,
        dateStr,
        timeStr,
        rec.studentId,
        rec.studentName,
        rec.affiliation,
        rec.model,
        rec.district,
        `ครั้งที่ ${rec.roundNumber}`,
        rec.totalRounds,
        rec.desCount,
        rec.desirable.join(' | ') || '-',
        rec.undCount,
        rec.undesirable.join(' | ') || '-',
        rec.netBalance > 0 ? `+${rec.netBalance} (เชิงบวกเด่น)` : rec.netBalance < 0 ? `${rec.netBalance} (ต้องเฝ้าระวัง)` : '0 (สมดุล)',
        rec.linkedSt5Score !== null ? rec.linkedSt5Score : '-',
        rec.linkedSt5Status ? rec.linkedSt5Status.level : '-'
      ].map(escapeCsv).join(',');
    });

    const csvContent = '\uFEFF' + [headers.map(escapeCsv).join(','), ...rows].join('\n');
    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.setAttribute('download', `Superadmin_Behavior_Report_${new Date().toISOString().slice(0, 10)}.csv`);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);

    if (triggerAlert) triggerAlert(`ดาวน์โหลดรายงานข้อมูลพฤติกรรม (${filteredRecords.length} รายการ) สำเร็จแล้วค่ะ ✦`, 'success');
  };

  // ข้อมูลสำหรับ Modal เจาะลึกรายบุคคล
  const inspectedStudentProfile = useMemo(() => {
    if (!inspectingStudentId) return null;
    return processedData.studentProfiles.find(sp => sp.studentId === inspectingStudentId) || null;
  }, [inspectingStudentId, processedData.studentProfiles]);

  const inspectedRecord = useMemo(() => {
    if (!inspectedStudentProfile) return null;
    if (inspectingRecordId) {
      const found = inspectedStudentProfile.records.find((r: any) => r.id === inspectingRecordId);
      if (found) return found;
    }
    return inspectedStudentProfile.latestRecord;
  }, [inspectedStudentProfile, inspectingRecordId]);

  return (
    <div className="space-y-6 animate-in fade-in duration-300">
      {/* 🟢 HEADER BANNER */}
      <div className="bg-white p-6 md:p-8 rounded-[2.5rem] shadow-sm border border-slate-100 flex flex-col lg:flex-row lg:items-center justify-between gap-6">
        <div className="flex items-start sm:items-center gap-4">
          <div className="w-14 h-14 rounded-2xl bg-gradient-to-br from-emerald-500 to-teal-600 text-white flex items-center justify-center shadow-lg shadow-emerald-200 shrink-0">
            <ClipboardList size={28} />
          </div>
          <div>
            <div className="flex items-center gap-2 flex-wrap">
              <span className="px-2.5 py-0.5 rounded-full text-[10px] font-black uppercase tracking-wider bg-purple-100 text-purple-700 border border-purple-200">
                {profile.role === 'superadmin' ? 'SUPERADMIN & ADMIN REPORT' : `สังกัด: ${displayAffiliation(profile.affiliation)}`}
              </span>
              <span className="px-2.5 py-0.5 rounded-full text-[10px] font-bold bg-teal-50 text-teal-700 border border-teal-200">
                Positive & Negative Behavior History
              </span>
            </div>
            <h2 className="text-xl md:text-2xl font-black text-slate-800 mt-1">
              ประวัติและรายงานการประเมินพฤติกรรม (เชิงบวก - เชิงลบ)
            </h2>
            <p className="text-xs md:text-sm text-slate-500 font-medium mt-0.5">
              ศูนย์รวมประวัติการประเมินพฤติกรรมพึงประสงค์ (เชิงบวก) และพฤติกรรมที่ต้องเฝ้าระวัง (เชิงลบ) รายครั้ง รายบุคคล และรายหมวดหมู่
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-3 shrink-0">
          <PrivacyToggleButton className="py-3 px-4 text-xs md:text-sm rounded-2xl" />
          <button
            onClick={handleExportCSV}
            className="px-5 py-3 bg-emerald-600 hover:bg-emerald-700 text-white rounded-2xl font-bold text-xs md:text-sm shadow-md shadow-emerald-100 transition flex items-center gap-2 cursor-pointer"
          >
            <Download size={16} /> ส่งออกตารางรายงาน (CSV)
          </button>
        </div>
      </div>

      {/* 🟢 4 KPI SUMMARY CARDS */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        {/* KPI 1: ยอดการประเมินพฤติกรรม */}
        <div className="bg-white p-5 rounded-[2rem] shadow-sm border border-slate-100 flex flex-col justify-between">
          <div className="flex items-center justify-between">
            <span className="text-xs font-bold text-slate-400">การประเมินพฤติกรรมรวม</span>
            <div className="w-10 h-10 rounded-xl bg-indigo-50 text-indigo-600 flex items-center justify-center border border-indigo-100">
              <ClipboardList size={20} />
            </div>
          </div>
          <div className="mt-3">
            <div className="flex items-baseline gap-2">
              <span className="text-3xl font-black text-slate-800">{analyticsStats.totalRecords}</span>
              <span className="text-xs font-bold text-slate-400">ครั้ง</span>
            </div>
            <p className="text-xs font-bold text-indigo-600 mt-1">
              ผู้รับการประเมิน {analyticsStats.uniqueStudentsCount} คน
            </p>
          </div>
        </div>

        {/* KPI 2: พฤติกรรมเชิงบวก (พึงประสงค์) */}
        <div className="bg-white p-5 rounded-[2rem] shadow-sm border border-teal-100 flex flex-col justify-between">
          <div className="flex items-center justify-between">
            <span className="text-xs font-bold text-teal-600">พฤติกรรมเชิงบวก (น่าชื่นชม)</span>
            <div className="w-10 h-10 rounded-xl bg-teal-50 text-teal-600 flex items-center justify-center border border-teal-100">
              <CheckCircle2 size={20} />
            </div>
          </div>
          <div className="mt-3">
            <div className="flex items-baseline gap-2">
              <span className="text-3xl font-black text-teal-600">{analyticsStats.totalDesItems}</span>
              <span className="text-xs font-bold text-slate-400">ข้อสะสม ({analyticsStats.studentsWithDesCount} คน)</span>
            </div>
            <p className="text-[11px] font-bold text-teal-700 mt-1 truncate" title={analyticsStats.topDesirable?.item || '-'}>
              เด่นสุด: {analyticsStats.topDesirable ? `${analyticsStats.topDesirable.item} (${analyticsStats.topDesirable.count})` : 'ยังไม่มีข้อมูล'}
            </p>
          </div>
        </div>

        {/* KPI 3: พฤติกรรมเชิงลบ (ต้องเฝ้าระวัง) */}
        <div className="bg-white p-5 rounded-[2rem] shadow-sm border border-rose-100 flex flex-col justify-between">
          <div className="flex items-center justify-between">
            <span className="text-xs font-bold text-rose-600">พฤติกรรมเชิงลบ (เฝ้าระวัง)</span>
            <div className="w-10 h-10 rounded-xl bg-rose-50 text-rose-600 flex items-center justify-center border border-rose-100">
              <AlertCircle size={20} />
            </div>
          </div>
          <div className="mt-3">
            <div className="flex items-baseline gap-2">
              <span className="text-3xl font-black text-rose-600">{analyticsStats.totalUndItems}</span>
              <span className="text-xs font-bold text-slate-400">ข้อสะสม ({analyticsStats.studentsWithUndCount} คน)</span>
            </div>
            <p className="text-[11px] font-bold text-rose-700 mt-1 truncate" title={analyticsStats.topUndesirable?.item || '-'}>
              พบสูงสุด: {analyticsStats.topUndesirable ? `${analyticsStats.topUndesirable.item} (${analyticsStats.topUndesirable.count})` : 'ไม่พบความเสี่ยง'}
            </p>
          </div>
        </div>

        {/* KPI 4: สัดส่วนสมดุลพฤติกรรม บวก vs ลบ */}
        <div className="bg-white p-5 rounded-[2rem] shadow-sm border border-slate-100 flex flex-col justify-between">
          <div className="flex items-center justify-between">
            <span className="text-xs font-bold text-slate-500">สัดส่วนพฤติกรรม บวก : ลบ</span>
            <span className="text-xs font-black text-teal-600 bg-teal-50 px-2.5 py-0.5 rounded-full border border-teal-200">
              {analyticsStats.positiveRatio}% : {analyticsStats.negativeRatio}%
            </span>
          </div>
          <div className="mt-3 space-y-2">
            <div className="w-full h-3 bg-rose-100 rounded-full overflow-hidden flex">
              <div
                className="h-full bg-teal-500 transition-all duration-500"
                style={{ width: `${analyticsStats.positiveRatio}%` }}
              />
              <div
                className="h-full bg-rose-500 transition-all duration-500"
                style={{ width: `${analyticsStats.negativeRatio}%` }}
              />
            </div>
            <div className="flex justify-between text-[11px] font-bold">
              <span className="text-teal-600">เฉลี่ยบวก {analyticsStats.avgDesPerRecord} ข้อ/ครั้ง</span>
              <span className="text-rose-500">เฉลี่ยลบ {analyticsStats.avgUndPerRecord} ข้อ/ครั้ง</span>
            </div>
          </div>
        </div>
      </div>

      {/* 🟢 FILTER & SUB-TAB NAVIGATION BAR */}
      <div className="bg-white p-6 rounded-[2.5rem] shadow-sm border border-slate-100 space-y-5">
        {/* Sub-view Switcher */}
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 border-b border-slate-100 pb-4">
          <div className="flex flex-wrap items-center gap-2 bg-slate-100 p-1.5 rounded-2xl">
            <button
              onClick={() => setSubView('records')}
              className={`px-4 py-2.5 rounded-xl text-xs font-bold transition-all flex items-center gap-2 ${
                subView === 'records' ? 'bg-white text-emerald-700 shadow-sm' : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <ClipboardList size={15} />
              รายการประเมินรายครั้ง ({filteredRecords.length})
            </button>
            <button
              onClick={() => setSubView('students')}
              className={`px-4 py-2.5 rounded-xl text-xs font-bold transition-all flex items-center gap-2 ${
                subView === 'students' ? 'bg-white text-emerald-700 shadow-sm' : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <Users size={15} />
              สรุปรายบุคคล ({filteredStudents.length} คน)
            </button>
            <button
              onClick={() => setSubView('categories')}
              className={`px-4 py-2.5 rounded-xl text-xs font-bold transition-all flex items-center gap-2 ${
                subView === 'categories' ? 'bg-white text-emerald-700 shadow-sm' : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <BarChart2 size={15} />
              วิเคราะห์รายหัวข้อ (บวก 10 / ลบ 10)
            </button>
            <button
              onClick={() => setSubView('affiliations')}
              className={`px-4 py-2.5 rounded-xl text-xs font-bold transition-all flex items-center gap-2 ${
                subView === 'affiliations' ? 'bg-white text-emerald-700 shadow-sm' : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <Layers size={15} />
              เปรียบเทียบรายสังกัด ({affiliationStats.length})
            </button>
          </div>

          {isFilterActive && (
            <button
              onClick={handleResetFilters}
              className="self-start md:self-auto text-xs font-bold text-rose-500 hover:text-rose-700 bg-rose-50 hover:bg-rose-100 px-3.5 py-2 rounded-xl border border-rose-200 transition flex items-center gap-1.5"
            >
              <X size={14} /> ล้างตัวกรองทั้งหมด
            </button>
          )}
        </div>

        {/* Multi-dimensional Filters */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-6 gap-3">
          {/* 1. Search */}
          <div className="relative">
            <Search className="w-4 h-4 absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400" />
            <input
              type="text"
              placeholder="ค้นหาชื่อ, @ID, สังกัด, พฤติกรรม..."
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              className="w-full pl-9 pr-8 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-xs font-medium text-slate-700 outline-none focus:ring-2 focus:ring-emerald-400 focus:bg-white"
            />
            {searchQuery && (
              <button
                onClick={() => setSearchQuery('')}
                className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600"
              >
                <X size={14} />
              </button>
            )}
          </div>

          {/* 2. Affiliation Filter */}
          <select
            value={selectedAffiliation}
            onChange={(e) => setSelectedAffiliation(e.target.value)}
            className="w-full px-3 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-xs font-bold text-slate-700 outline-none focus:ring-2 focus:ring-emerald-400"
          >
            <option value="all">🏫 ทุกสังกัด / โรงเรียน / ชุมชน</option>
            {availableAffiliations.map((aff) => (
              <option key={aff} value={aff}>{aff}</option>
            ))}
          </select>

          {/* 3. Model & District Filter */}
          <div className="grid grid-cols-2 gap-2">
            <select
              value={selectedModel}
              onChange={(e) => setSelectedModel(e.target.value)}
              className="w-full px-2.5 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-xs font-bold text-slate-700 outline-none focus:ring-2 focus:ring-emerald-400"
            >
              <option value="all">ทุกโมเดล</option>
              {modelOptions.map(m => <option key={m} value={m}>{m}</option>)}
            </select>
            <select
              value={selectedDistrict}
              onChange={(e) => setSelectedDistrict(e.target.value)}
              className="w-full px-2.5 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-xs font-bold text-slate-700 outline-none focus:ring-2 focus:ring-emerald-400"
            >
              <option value="all">ทุกอำเภอ</option>
              {districtOptions.map(d => <option key={d} value={d}>อ.{d}</option>)}
            </select>
          </div>

          {/* 4. Behavior Type Filter (Positive / Negative) */}
          <select
            value={behaviorTypeFilter}
            onChange={(e) => setBehaviorTypeFilter(e.target.value)}
            className="w-full px-3 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-xs font-bold text-slate-700 outline-none focus:ring-2 focus:ring-emerald-400"
          >
            <option value="all">⚖️ ทุกประเภทพฤติกรรม (บวก & ลบ)</option>
            <option value="has_positive">🟢 พบพฤติกรรมเชิงบวก (≥ 1 ข้อ)</option>
            <option value="positive_only">✨ เชิงบวกอย่างเดียว (ไร้ความเสี่ยง)</option>
            <option value="has_negative">🔴 พบพฤติกรรมเชิงลบ/เฝ้าระวัง (≥ 1 ข้อ)</option>
            <option value="negative_dominant">🚨 เชิงลบมากกว่าเชิงบวก (เฝ้าระวังพิเศษ)</option>
            <option value="both">🔄 พบทั้งเชิงบวกและเชิงลบควบคู่กัน</option>
          </select>

          {/* 5. Specific Behavior Item Filter */}
          <select
            value={specificItemFilter}
            onChange={(e) => setSpecificItemFilter(e.target.value)}
            className="w-full px-3 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-xs font-bold text-slate-700 outline-none focus:ring-2 focus:ring-emerald-400"
          >
            <option value="all">📌 ทุกหัวข้อพฤติกรรมย่อย (20 ข้อ)</option>
            <optgroup label="🟢 พฤติกรรมเชิงบวก (น่าชื่นชม)">
              {allDesirableItems.map(({ item }) => (
                <option key={`opt-des-${item}`} value={item}>+ {item}</option>
              ))}
            </optgroup>
            <optgroup label="🔴 พฤติกรรมเชิงลบ (ต้องเฝ้าระวัง)">
              {allUndesirableItems.map(({ item }) => (
                <option key={`opt-und-${item}`} value={item}>- {item}</option>
              ))}
            </optgroup>
          </select>

          {/* 6. Round Filter */}
          <select
            value={roundFilter}
            onChange={(e) => setRoundFilter(e.target.value)}
            className="w-full px-3 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-xs font-bold text-slate-700 outline-none focus:ring-2 focus:ring-emerald-400"
          >
            <option value="all">🕒 ทุกรอบการประเมิน</option>
            <option value="latest">⭐ เฉพาะครั้งล่าสุดของแต่ละคน</option>
            <option value="1">ครั้งที่ 1 (ประเมินรอบแรก)</option>
            <option value="2">ครั้งที่ 2 (ติดตามผล)</option>
            <option value="3+">ครั้งที่ 3 ขึ้นไป (ติดตามต่อเนื่อง)</option>
          </select>
        </div>

        {/* Active Specific Item Banner */}
        {specificItemFilter !== 'all' && (
          <div className="flex items-center justify-between bg-emerald-50/80 border border-emerald-200 px-4 py-2.5 rounded-2xl text-xs">
            <div className="flex items-center gap-2 font-bold text-emerald-800">
              <Filter size={14} className="text-emerald-600" />
              <span>กำลังกรองเฉพาะผู้เรียนที่มีพฤติกรรมหัวข้อ:</span>
              <span className="px-2.5 py-0.5 rounded-full bg-white border border-emerald-300 text-emerald-700 font-black">
                {specificItemFilter}
              </span>
            </div>
            <button
              onClick={() => setSpecificItemFilter('all')}
              className="text-emerald-700 hover:text-rose-600 font-bold underline"
            >
              แสดงทุกหัวข้อ
            </button>
          </div>
        )}
      </div>

      {/* =========================================================
          VIEW 1: รายการประเมินพฤติกรรมรายครั้ง (DETAILED ASSESSMENT LOGS)
          ========================================================= */}
      {subView === 'records' && (
        <div className="bg-white rounded-[2.5rem] shadow-sm border border-slate-100 overflow-hidden">
          {filteredRecords.length > 0 ? (
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse min-w-[1050px]">
                <thead className="bg-slate-50 border-b border-slate-200 text-slate-500 text-xs font-bold">
                  <tr>
                    <th className="p-4 pl-6 w-14 text-center">ลำดับ</th>
                    <th className="p-4">ผู้รับการประเมิน / สังกัด</th>
                    <th className="p-4 text-center">รอบประเมิน & วันที่</th>
                    <th className="p-4 w-[28%]">
                      <span className="inline-flex items-center gap-1.5 text-teal-700">
                        <CheckCircle2 size={14} /> รายละเอียดพฤติกรรมเชิงบวก (พึงประสงค์)
                      </span>
                    </th>
                    <th className="p-4 w-[28%]">
                      <span className="inline-flex items-center gap-1.5 text-rose-600">
                        <AlertCircle size={14} /> รายละเอียดพฤติกรรมเชิงลบ (เฝ้าระวัง)
                      </span>
                    </th>
                    <th className="p-4 text-center">ST-5 อ้างอิง</th>
                    <th className="p-4 pr-6 text-right">จัดการ / เจาะลึก</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 text-sm">
                  {paginatedDataset.map((rec: any, idx: number) => {
                    const seqNum = (safeCurrentPage - 1) * pageSize + idx + 1;
                    return (
                      <tr key={`beh-rec-${rec.id}-${seqNum}`} className="hover:bg-slate-50/70 transition-colors align-top">
                        <td className="p-4 pl-6 text-center">
                          <span className="w-7 h-7 rounded-full bg-slate-100 text-slate-600 font-bold inline-flex items-center justify-center text-xs border border-slate-200">
                            {seqNum}
                          </span>
                        </td>

                        {/* ข้อมูลผู้เรียน & สังกัด */}
                        <td className="p-4">
                          <button
                            onClick={() => {
                              setInspectingStudentId(rec.studentId);
                              setInspectingRecordId(rec.id);
                            }}
                            className="font-bold text-slate-800 hover:text-emerald-600 hover:underline text-left block"
                          >
                            {rec.studentName}
                          </button>
                          <div className="flex items-center gap-1.5 mt-1 flex-wrap">
                            <span className="text-[10px] font-mono text-slate-400">@{rec.studentId}</span>
                            <span className="text-[10px] font-bold bg-indigo-50 text-indigo-600 px-2 py-0.5 rounded-md border border-indigo-100">
                              {rec.affiliation}
                            </span>
                            <span className="text-[10px] text-slate-400">
                              ({rec.model} • อ.{rec.district})
                            </span>
                          </div>
                        </td>

                        {/* รอบประเมิน & วันที่ */}
                        <td className="p-4 text-center">
                          <div className="inline-flex flex-col items-center">
                            <span className="px-3 py-1 rounded-full text-xs font-black bg-purple-50 text-purple-700 border border-purple-200">
                              ครั้งที่ {rec.roundNumber} / {rec.totalRounds}
                            </span>
                            <span className="text-[11px] text-slate-400 font-medium mt-1">
                              {rec.timestamp ? new Date(rec.timestamp).toLocaleDateString('th-TH', { day: '2-digit', month: 'short', year: '2-digit' }) : '-'}
                            </span>
                            {rec.isLatest && rec.totalRounds > 1 && (
                              <span className="text-[9px] font-bold bg-amber-100 text-amber-800 px-1.5 py-0.2 rounded mt-0.5">
                                รอบล่าสุด
                              </span>
                            )}
                          </div>
                        </td>

                        {/* พฤติกรรมเชิงบวก */}
                        <td className="p-4">
                          {rec.desCount > 0 ? (
                            <div className="space-y-1.5">
                              <span className="inline-flex items-center gap-1 text-[11px] font-black text-teal-700 bg-teal-50 px-2.5 py-0.5 rounded-full border border-teal-200">
                                <CheckCircle2 size={12} /> พบ {rec.desCount} ข้อเด่น
                              </span>
                              <div className="flex flex-wrap gap-1">
                                {rec.desirable.map((item: string, i: number) => (
                                  <span
                                    key={`d-${i}`}
                                    onClick={() => setSpecificItemFilter(item)}
                                    className="cursor-pointer text-[11px] font-semibold bg-teal-50/70 hover:bg-teal-100 text-teal-800 px-2 py-0.5 rounded-lg border border-teal-200/80 transition"
                                    title="คลิกเพื่อกรองเฉพาะหัวข้อนี้"
                                  >
                                    + {item}
                                  </span>
                                ))}
                              </div>
                            </div>
                          ) : (
                            <span className="text-xs text-slate-400 italic">ไม่พบรายการที่บันทึก</span>
                          )}
                        </td>

                        {/* พฤติกรรมเชิงลบ */}
                        <td className="p-4">
                          {rec.undCount > 0 ? (
                            <div className="space-y-1.5">
                              <span className="inline-flex items-center gap-1 text-[11px] font-black text-rose-700 bg-rose-50 px-2.5 py-0.5 rounded-full border border-rose-200">
                                <AlertCircle size={12} /> เฝ้าระวัง {rec.undCount} ข้อ
                              </span>
                              <div className="flex flex-wrap gap-1">
                                {rec.undesirable.map((item: string, i: number) => (
                                  <span
                                    key={`u-${i}`}
                                    onClick={() => setSpecificItemFilter(item)}
                                    className="cursor-pointer text-[11px] font-semibold bg-rose-50/80 hover:bg-rose-100 text-rose-800 px-2 py-0.5 rounded-lg border border-rose-200 transition"
                                    title="คลิกเพื่อกรองเฉพาะหัวข้อนี้"
                                  >
                                    - {item}
                                  </span>
                                ))}
                              </div>
                            </div>
                          ) : (
                            <span className="inline-flex items-center gap-1 text-xs font-bold text-emerald-600 bg-emerald-50/60 px-2.5 py-1 rounded-xl border border-emerald-100">
                              <ShieldCheck size={14} /> ปกติ (ไม่พบพฤติกรรมเสี่ยง)
                            </span>
                          )}
                        </td>

                        {/* ST-5 อ้างอิง */}
                        <td className="p-4 text-center">
                          {rec.linkedSt5Status ? (
                            <div className="inline-flex flex-col items-center">
                              <span className="text-sm font-black text-slate-800">
                                {rec.linkedSt5Score} <span className="text-[10px] font-normal text-slate-400">/15</span>
                              </span>
                              <span className={`text-[10px] font-bold px-2 py-0.5 rounded-full border mt-0.5 ${rec.linkedSt5Status.color}`}>
                                {rec.linkedSt5Status.level}
                              </span>
                              {rec.linkedSt5RoundNum && (
                                <span className="text-[9px] text-slate-400 mt-0.5">ST-5 ครั้งที่ {rec.linkedSt5RoundNum}</span>
                              )}
                            </div>
                          ) : (
                            <span className="text-xs text-slate-400">-</span>
                          )}
                        </td>

                        {/* จัดการ / ดูรายละเอียด */}
                        <td className="p-4 pr-6 text-right">
                          <div className="flex items-center justify-end gap-1.5">
                            <button
                              onClick={() => {
                                setInspectingStudentId(rec.studentId);
                                setInspectingRecordId(rec.id);
                              }}
                              className="px-3 py-1.5 bg-emerald-50 hover:bg-emerald-100 text-emerald-700 border border-emerald-200 rounded-xl text-xs font-bold transition inline-flex items-center gap-1"
                            >
                              รายละเอียด <ChevronRight size={14} />
                            </button>
                            <button
                              onClick={() => handleDeleteBehaviorRecord(rec)}
                              className="p-1.5 text-slate-400 hover:text-rose-600 hover:bg-rose-50 rounded-xl transition"
                              title="ลบรายการประเมินนี้"
                            >
                              <X size={15} />
                            </button>
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          ) : (
            <div className="p-12 text-center space-y-3">
              <ClipboardList className="mx-auto text-slate-300" size={48} />
              <p className="font-bold text-slate-700 text-base">ไม่พบรายการประเมินพฤติกรรมตามเงื่อนไขที่เลือก</p>
              <p className="text-xs text-slate-400">ลองเปลี่ยนตัวกรองสังกัด ประเภทพฤติกรรม หรือล้างตัวกรองทั้งหมด</p>
            </div>
          )}

          {/* Pagination Footer */}
          {totalCount > 0 && (
            <div className="p-4 bg-slate-50 border-t border-slate-100 flex flex-col sm:flex-row items-center justify-between gap-3 text-xs text-slate-600">
              <div className="flex items-center gap-2">
                <span>แสดง {Math.min((safeCurrentPage - 1) * pageSize + 1, totalCount)} - {Math.min(safeCurrentPage * pageSize, totalCount)} จาก {totalCount} รายการ</span>
                <span className="text-slate-300">|</span>
                <span>ต่อหน้า:</span>
                <select
                  value={pageSize}
                  onChange={(e) => setPageSize(Number(e.target.value))}
                  className="bg-white border border-slate-200 rounded-lg px-2 py-1 font-bold text-slate-700"
                >
                  <option value={15}>15</option>
                  <option value={25}>25</option>
                  <option value={50}>50</option>
                  <option value={100}>100</option>
                  <option value={999999}>ทั้งหมด</option>
                </select>
              </div>
              {totalPages > 1 && (
                <div className="flex items-center gap-1.5">
                  <button onClick={() => setCurrentPage(1)} disabled={safeCurrentPage === 1} className="p-1.5 rounded-lg border border-slate-200 bg-white disabled:opacity-40"><ChevronsLeft size={15} /></button>
                  <button onClick={() => setCurrentPage(p => Math.max(1, p - 1))} disabled={safeCurrentPage === 1} className="p-1.5 rounded-lg border border-slate-200 bg-white disabled:opacity-40"><ChevronLeft size={15} /></button>
                  <span className="px-3 py-1 font-bold bg-white border border-slate-200 rounded-lg">หน้า {safeCurrentPage} / {totalPages}</span>
                  <button onClick={() => setCurrentPage(p => Math.min(totalPages, p + 1))} disabled={safeCurrentPage === totalPages} className="p-1.5 rounded-lg border border-slate-200 bg-white disabled:opacity-40"><ChevronRight size={15} /></button>
                  <button onClick={() => setCurrentPage(totalPages)} disabled={safeCurrentPage === totalPages} className="p-1.5 rounded-lg border border-slate-200 bg-white disabled:opacity-40"><ChevronsRight size={15} /></button>
                </div>
              )}
            </div>
          )}
        </div>
      )}

      {/* =========================================================
          VIEW 2: สรุปโปรไฟล์พฤติกรรมรายบุคคล (STUDENT BEHAVIOR PROFILES)
          ========================================================= */}
      {subView === 'students' && (
        <div className="bg-white rounded-[2.5rem] shadow-sm border border-slate-100 overflow-hidden">
          {filteredStudents.length > 0 ? (
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse min-w-[1000px]">
                <thead className="bg-slate-50 border-b border-slate-200 text-slate-500 text-xs font-bold">
                  <tr>
                    <th className="p-4 pl-6 w-14 text-center">ลำดับ</th>
                    <th className="p-4">ชื่อ-สกุล / สังกัด</th>
                    <th className="p-4 text-center">จำนวนครั้ง</th>
                    <th className="p-4">จุดแข็ง / พฤติกรรมเชิงบวกที่พบ (Unique)</th>
                    <th className="p-4">ความเสี่ยง / พฤติกรรมเชิงลบที่พบ (Unique)</th>
                    <th className="p-4 text-center">แนวโน้มพฤติกรรม</th>
                    <th className="p-4 pr-6 text-right">ประวัติเชิงลึก</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 text-sm">
                  {paginatedDataset.map((sp: any, idx: number) => {
                    const seqNum = (safeCurrentPage - 1) * pageSize + idx + 1;
                    return (
                      <tr key={`sp-beh-${sp.studentId}-${seqNum}`} className="hover:bg-slate-50/70 transition-colors align-top">
                        <td className="p-4 pl-6 text-center">
                          <span className="w-7 h-7 rounded-full bg-slate-100 text-slate-600 font-bold inline-flex items-center justify-center text-xs border border-slate-200">
                            {seqNum}
                          </span>
                        </td>
                        <td className="p-4">
                          <button
                            onClick={() => {
                              setInspectingStudentId(sp.studentId);
                              setInspectingRecordId(sp.latestRecord?.id || null);
                            }}
                            className="font-bold text-slate-800 hover:text-emerald-600 hover:underline text-left"
                          >
                            {sp.studentName}
                          </button>
                          <div className="flex items-center gap-1.5 mt-1 flex-wrap">
                            <span className="text-[10px] font-mono text-slate-400">@{sp.studentId}</span>
                            <span className="text-[10px] font-bold bg-indigo-50 text-indigo-600 px-2 py-0.5 rounded-md border border-indigo-100">
                              {sp.affiliation}
                            </span>
                          </div>
                        </td>
                        <td className="p-4 text-center">
                          <span className="px-3 py-1 rounded-full text-xs font-black bg-purple-50 text-purple-700 border border-purple-200">
                            {sp.totalAssessments} ครั้ง
                          </span>
                        </td>
                        <td className="p-4">
                          {sp.uniqueDesirable.length > 0 ? (
                            <div className="space-y-1">
                              <span className="text-[11px] font-black text-teal-700 block">
                                รวม {sp.uniqueDesirable.length} หัวข้อ (สะสม {sp.totalDesirableCount} ครั้ง)
                              </span>
                              <div className="flex flex-wrap gap-1">
                                {sp.uniqueDesirable.map((d: string, i: number) => (
                                  <span key={i} className="text-[10px] font-semibold bg-teal-50 text-teal-800 px-2 py-0.5 rounded-md border border-teal-200">
                                    + {d}
                                  </span>
                                ))}
                              </div>
                            </div>
                          ) : (
                            <span className="text-xs text-slate-400 italic">ยังไม่มีบันทึกเชิงบวก</span>
                          )}
                        </td>
                        <td className="p-4">
                          {sp.uniqueUndesirable.length > 0 ? (
                            <div className="space-y-1">
                              <span className="text-[11px] font-black text-rose-700 block">
                                รวม {sp.uniqueUndesirable.length} หัวข้อ (สะสม {sp.totalUndesirableCount} ครั้ง)
                              </span>
                              <div className="flex flex-wrap gap-1">
                                {sp.uniqueUndesirable.map((u: string, i: number) => (
                                  <span key={i} className="text-[10px] font-semibold bg-rose-50 text-rose-800 px-2 py-0.5 rounded-md border border-rose-200">
                                    - {u}
                                  </span>
                                ))}
                              </div>
                            </div>
                          ) : (
                            <span className="text-xs font-bold text-emerald-600">ไม่พบพฤติกรรมเสี่ยง</span>
                          )}
                        </td>
                        <td className="p-4 text-center">
                          {sp.totalAssessments > 1 ? (
                            <div className="inline-flex flex-col items-center gap-1 text-xs">
                              <span className={`font-bold px-2 py-0.5 rounded-md border ${
                                sp.desDiff > 0 ? 'bg-teal-50 text-teal-700 border-teal-200' : sp.desDiff < 0 ? 'bg-amber-50 text-amber-700 border-amber-200' : 'bg-slate-50 text-slate-600 border-slate-200'
                              }`}>
                                เชิงบวก: {sp.desDiff > 0 ? `+${sp.desDiff}` : sp.desDiff}
                              </span>
                              <span className={`font-bold px-2 py-0.5 rounded-md border ${
                                sp.undDiff < 0 ? 'bg-emerald-50 text-emerald-700 border-emerald-200' : sp.undDiff > 0 ? 'bg-rose-50 text-rose-700 border-rose-200' : 'bg-slate-50 text-slate-600 border-slate-200'
                              }`}>
                                เชิงลบ: {sp.undDiff > 0 ? `+${sp.undDiff}` : sp.undDiff}
                              </span>
                            </div>
                          ) : (
                            <span className="text-[11px] text-slate-400">ประเมิน 1 ครั้ง</span>
                          )}
                        </td>
                        <td className="p-4 pr-6 text-right">
                          <button
                            onClick={() => {
                              setInspectingStudentId(sp.studentId);
                              setInspectingRecordId(sp.latestRecord?.id || null);
                            }}
                            className="px-3.5 py-1.5 bg-purple-50 hover:bg-purple-100 text-purple-700 border border-purple-200 rounded-xl text-xs font-bold transition inline-flex items-center gap-1"
                          >
                            ดูโปรไฟล์ <ChevronRight size={14} />
                          </button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          ) : (
            <div className="p-12 text-center text-slate-400 text-sm">ไม่พบข้อมูลผู้เรียนตามตัวกรอง</div>
          )}
        </div>
      )}

      {/* =========================================================
          VIEW 3: วิเคราะห์รายหมวดหมู่และหัวข้อ (CATEGORY & ITEM FREQUENCY MATRIX)
          ========================================================= */}
      {subView === 'categories' && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          {/* ฝั่งซ้าย: พฤติกรรมเชิงบวก (4 หมวด 10 ข้อ) */}
          <div className="bg-white p-6 md:p-8 rounded-[2.5rem] shadow-sm border border-teal-100 space-y-6">
            <div className="flex items-center justify-between border-b border-teal-100 pb-4">
              <div>
                <h3 className="text-lg font-black text-teal-800 flex items-center gap-2">
                  <CheckCircle2 className="text-teal-500" size={22} />
                  พฤติกรรมเชิงบวก (พึงประสงค์) 10 หัวข้อ
                </h3>
                <p className="text-xs text-slate-500 mt-0.5">คลิกที่หัวข้อใดก็ได้เพื่อกรองดูรายชื่อนักเรียนที่มีจุดแข็งข้อนั้น</p>
              </div>
              <span className="px-3 py-1 rounded-full bg-teal-50 text-teal-700 font-black text-xs border border-teal-200">
                รวม {analyticsStats.totalDesItems} ครั้ง
              </span>
            </div>

            <div className="space-y-6">
              {behaviors.desirable.map((group, gIdx) => (
                <div key={`des-cat-${gIdx}`} className="bg-teal-50/30 p-4 rounded-2xl border border-teal-100/80 space-y-3">
                  <h4 className="text-xs font-black text-teal-800 uppercase tracking-wider flex items-center gap-2">
                    <span className="w-2 h-2 rounded-full bg-teal-500"></span>
                    {group.cat}
                  </h4>
                  <div className="space-y-2.5">
                    {group.items.map((itemName) => {
                      const stat = analyticsStats.desRanking.find(d => d.item === itemName) || { count: 0, studentCount: 0, pctStudents: 0 };
                      const maxDes = Math.max(1, analyticsStats.desRanking[0]?.count || 1);
                      const barPct = (stat.count / maxDes) * 100;
                      return (
                        <div
                          key={itemName}
                          onClick={() => {
                            setSpecificItemFilter(itemName);
                            setSubView('records');
                          }}
                          className="bg-white p-3.5 rounded-xl border border-teal-100 hover:border-teal-300 hover:shadow-xs transition cursor-pointer"
                        >
                          <div className="flex items-center justify-between text-xs font-bold text-slate-700 mb-1.5">
                            <span className="flex items-center gap-1.5">
                              <CheckCircle2 size={14} className="text-teal-500 shrink-0" />
                              {itemName}
                            </span>
                            <div className="flex items-center gap-2">
                              <span className="text-teal-700 font-black">{stat.count} ครั้ง</span>
                              <span className="text-[10px] bg-teal-50 text-teal-600 px-2 py-0.5 rounded-full border border-teal-200">
                                {stat.studentCount} คน ({stat.pctStudents}%)
                              </span>
                            </div>
                          </div>
                          <div className="w-full h-2 bg-slate-100 rounded-full overflow-hidden">
                            <div className="h-full bg-teal-500 rounded-full transition-all duration-500" style={{ width: `${stat.count === 0 ? 0 : Math.max(4, barPct)}%` }} />
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>
              ))}
            </div>
          </div>

          {/* ฝั่งขวา: พฤติกรรมเชิงลบ (5 หมวด 10 ข้อ) */}
          <div className="bg-white p-6 md:p-8 rounded-[2.5rem] shadow-sm border border-rose-100 space-y-6">
            <div className="flex items-center justify-between border-b border-rose-100 pb-4">
              <div>
                <h3 className="text-lg font-black text-rose-800 flex items-center gap-2">
                  <AlertCircle className="text-rose-500" size={22} />
                  พฤติกรรมเชิงลบ (ต้องเฝ้าระวัง) 10 หัวข้อ
                </h3>
                <p className="text-xs text-slate-500 mt-0.5">คลิกที่หัวข้อใดก็ได้เพื่อกรองดูรายชื่อนักเรียนที่ต้องเฝ้าระวังในข้อนั้น</p>
              </div>
              <span className="px-3 py-1 rounded-full bg-rose-50 text-rose-700 font-black text-xs border border-rose-200">
                รวม {analyticsStats.totalUndItems} ครั้ง
              </span>
            </div>

            <div className="space-y-6">
              {behaviors.undesirable.map((group, gIdx) => (
                <div key={`und-cat-${gIdx}`} className="bg-rose-50/30 p-4 rounded-2xl border border-rose-100/80 space-y-3">
                  <h4 className="text-xs font-black text-rose-800 uppercase tracking-wider flex items-center gap-2">
                    <span className="w-2 h-2 rounded-full bg-rose-500"></span>
                    {group.cat}
                  </h4>
                  <div className="space-y-2.5">
                    {group.items.map((itemName) => {
                      const stat = analyticsStats.undRanking.find(d => d.item === itemName) || { count: 0, studentCount: 0, pctStudents: 0 };
                      const maxUnd = Math.max(1, analyticsStats.undRanking[0]?.count || 1);
                      const barPct = (stat.count / maxUnd) * 100;
                      return (
                        <div
                          key={itemName}
                          onClick={() => {
                            setSpecificItemFilter(itemName);
                            setSubView('records');
                          }}
                          className="bg-white p-3.5 rounded-xl border border-rose-100 hover:border-rose-300 hover:shadow-xs transition cursor-pointer"
                        >
                          <div className="flex items-center justify-between text-xs font-bold text-slate-700 mb-1.5">
                            <span className="flex items-center gap-1.5">
                              <AlertCircle size={14} className="text-rose-500 shrink-0" />
                              {itemName}
                            </span>
                            <div className="flex items-center gap-2">
                              <span className="text-rose-600 font-black">{stat.count} ครั้ง</span>
                              <span className="text-[10px] bg-rose-50 text-rose-600 px-2 py-0.5 rounded-full border border-rose-200">
                                {stat.studentCount} คน ({stat.pctStudents}%)
                              </span>
                            </div>
                          </div>
                          <div className="w-full h-2 bg-slate-100 rounded-full overflow-hidden">
                            <div className="h-full bg-rose-500 rounded-full transition-all duration-500" style={{ width: `${stat.count === 0 ? 0 : Math.max(4, barPct)}%` }} />
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* =========================================================
          VIEW 4: เปรียบเทียบรายสังกัด/โรงเรียน/ชุมชน (AFFILIATION BREAKDOWN)
          ========================================================= */}
      {subView === 'affiliations' && (
        <div className="bg-white rounded-[2.5rem] shadow-sm border border-slate-100 overflow-hidden">
          <div className="p-6 border-b border-slate-100 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
            <div>
              <h3 className="font-black text-base text-slate-800 flex items-center gap-2">
                <Layers size={18} className="text-emerald-600" />
                ตารางเปรียบเทียบผลการประเมินพฤติกรรมเชิงบวก-เชิงลบ แยกตามสังกัด
              </h3>
              <p className="text-xs text-slate-500 mt-0.5">คลิกที่ชื่อสังกัดเพื่อกรองดูรายการประเมินเฉพาะหน่วยงานนั้น</p>
            </div>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse min-w-[980px]">
              <thead className="bg-slate-50 border-b border-slate-200 text-slate-500 text-xs font-bold">
                <tr>
                  <th className="p-4 pl-6">หน่วยงาน / สถานศึกษา / ชุมชน</th>
                  <th className="p-4 text-center">โมเดล / อำเภอ</th>
                  <th className="p-4 text-center">ผู้รับการประเมิน (คน)</th>
                  <th className="p-4 text-center">จำนวนครั้ง</th>
                  <th className="p-4 text-center text-teal-700">รวมเชิงบวก (ข้อ)</th>
                  <th className="p-4 text-center text-rose-600">รวมเชิงลบ (ข้อ)</th>
                  <th className="p-4">พฤติกรรมเชิงบวกเด่นสุด</th>
                  <th className="p-4 pr-6">พฤติกรรมเฝ้าระวังสูงสุด</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-sm">
                {affiliationStats.map((row) => (
                  <tr key={row.affiliation} className="hover:bg-slate-50/70 transition-colors">
                    <td className="p-4 pl-6">
                      <button
                        onClick={() => {
                          setSelectedAffiliation(row.affiliation);
                          setSubView('records');
                        }}
                        className="font-bold text-slate-800 hover:text-emerald-600 hover:underline text-left"
                      >
                        {row.affiliation}
                      </button>
                    </td>
                    <td className="p-4 text-center">
                      <span className="text-[10px] font-black bg-indigo-50 text-indigo-600 px-2 py-0.5 rounded-full mr-1">{row.model}</span>
                      <span className="text-xs text-slate-500">อ.{row.district}</span>
                    </td>
                    <td className="p-4 text-center">
                      <span className="font-black text-slate-800">{row.evaluatedStudents}</span>
                      <span className="text-xs text-slate-400"> / {row.totalStudents} คน ({row.coveragePct}%)</span>
                    </td>
                    <td className="p-4 text-center font-bold text-purple-700">{row.totalAssessments}</td>
                    <td className="p-4 text-center">
                      <span className="px-2.5 py-1 rounded-lg bg-teal-50 text-teal-700 font-black text-xs border border-teal-200">
                        +{row.desSum}
                      </span>
                    </td>
                    <td className="p-4 text-center">
                      <span className="px-2.5 py-1 rounded-lg bg-rose-50 text-rose-700 font-black text-xs border border-rose-200">
                        -{row.undSum} ({row.riskStudentsCount} คน)
                      </span>
                    </td>
                    <td className="p-4 text-xs font-semibold text-teal-700">{row.topDesirable}</td>
                    <td className="p-4 pr-6 text-xs font-semibold text-rose-600">{row.topUndesirable}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* =========================================================
          MODAL: เจาะลึกรายละเอียดการประเมินพฤติกรรมรายบุคคล (INSPECTOR MODAL)
          ========================================================= */}
      {inspectedStudentProfile && inspectedRecord && (
        <div className="fixed inset-0 z-[110] bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4 overflow-y-auto animate-in fade-in duration-200">
          <div className="bg-white w-full max-w-4xl rounded-[2.5rem] shadow-2xl border border-slate-100 p-6 md:p-8 space-y-6 max-h-[92vh] overflow-y-auto custom-scrollbar">
            {/* Modal Header */}
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-slate-100 pb-5">
              <div className="flex items-center gap-4">
                <div className="w-14 h-14 rounded-2xl bg-gradient-to-br from-emerald-500 to-teal-600 text-white flex items-center justify-center font-black text-2xl shadow-md">
                  {inspectedStudentProfile.studentName.charAt(0)}
                </div>
                <div>
                  <div className="flex items-center gap-2 flex-wrap">
                    <h3 className="text-xl font-black text-slate-800">{inspectedStudentProfile.studentName}</h3>
                    <span className="text-xs font-mono text-slate-400">@{inspectedStudentProfile.studentId}</span>
                  </div>
                  <div className="flex items-center gap-2 mt-1 flex-wrap">
                    <span className="text-xs font-bold bg-indigo-50 text-indigo-700 px-2.5 py-0.5 rounded-full border border-indigo-100">
                      📍 {inspectedStudentProfile.affiliation} ({inspectedStudentProfile.model} • อ.{inspectedStudentProfile.district})
                    </span>
                    {inspectedRecord.linkedSt5Status && (
                      <span className={`text-xs font-bold px-2.5 py-0.5 rounded-full border ${inspectedRecord.linkedSt5Status.color}`}>
                        ST-5 อ้างอิง: {inspectedRecord.linkedSt5Score}/15 ({inspectedRecord.linkedSt5Status.level})
                      </span>
                    )}
                  </div>
                </div>
              </div>
              <button
                onClick={() => {
                  setInspectingStudentId(null);
                  setInspectingRecordId(null);
                }}
                className="self-end sm:self-auto p-2 text-slate-400 hover:text-rose-500 hover:bg-rose-50 rounded-full transition"
              >
                <XCircle size={28} />
              </button>
            </div>

            {/* Round Selector Bar (กรณีประเมินหลายครั้ง) */}
            <div className="flex flex-wrap items-center justify-between gap-3 bg-slate-50 p-4 rounded-2xl border border-slate-200/80">
              <div className="flex items-center gap-2 flex-wrap">
                <span className="text-xs font-bold text-slate-500 mr-1">เลือกรอบการประเมินพฤติกรรม:</span>
                {inspectedStudentProfile.records.map((r: any) => (
                  <button
                    key={r.id}
                    onClick={() => setInspectingRecordId(r.id)}
                    className={`px-3 py-1.5 rounded-xl text-xs font-bold transition border ${
                      inspectedRecord.id === r.id
                        ? 'bg-emerald-600 text-white border-emerald-600 shadow-xs'
                        : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-100'
                    }`}
                  >
                    ครั้งที่ {r.roundNumber} ({r.timestamp ? new Date(r.timestamp).toLocaleDateString('th-TH', { day: '2-digit', month: 'short', year: '2-digit' }) : '-'})
                  </button>
                ))}
              </div>
              <span className="text-xs font-bold text-slate-400">
                บันทึกเมื่อ: {inspectedRecord.timestamp ? new Date(inspectedRecord.timestamp).toLocaleString('th-TH') : '-'}
              </span>
            </div>

            {/* Detailed Category Checklist Comparison (Positive vs Negative) */}
            <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
              {/* พฤติกรรมเชิงบวกครบ 4 หมวด */}
              <div className="bg-teal-50/40 p-5 rounded-3xl border border-teal-200/80 space-y-4">
                <div className="flex items-center justify-between border-b border-teal-200/60 pb-3">
                  <h4 className="font-black text-sm text-teal-800 flex items-center gap-2">
                    <CheckCircle2 size={18} className="text-teal-600" />
                    พฤติกรรมเชิงบวก (พึงประสงค์)
                  </h4>
                  <span className="px-2.5 py-0.5 rounded-full bg-teal-600 text-white font-black text-xs">
                    พบ {inspectedRecord.desCount} / 10 ข้อ
                  </span>
                </div>
                <div className="space-y-3">
                  {behaviors.desirable.map((cat, idx) => (
                    <div key={idx} className="bg-white p-3.5 rounded-2xl border border-teal-100 space-y-2">
                      <p className="text-xs font-black text-slate-700">{cat.cat}</p>
                      <div className="space-y-1.5">
                        {cat.items.map((item) => {
                          const isChecked = inspectedRecord.desirable.includes(item);
                          return (
                            <div
                              key={item}
                              className={`flex items-center justify-between px-3 py-1.5 rounded-xl text-xs font-bold border ${
                                isChecked
                                  ? 'bg-teal-50 text-teal-800 border-teal-300'
                                  : 'bg-slate-50/60 text-slate-400 border-slate-100'
                              }`}
                            >
                              <span className="flex items-center gap-2">
                                {isChecked ? <CheckCircle2 size={14} className="text-teal-600 shrink-0" /> : <Minus size={14} className="text-slate-300 shrink-0" />}
                                {item}
                              </span>
                              {isChecked && <span className="text-[10px] font-black text-teal-600">✓ ตรวจพบ</span>}
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  ))}
                </div>
              </div>

              {/* พฤติกรรมเชิงลบครบ 5 หมวด */}
              <div className="bg-rose-50/40 p-5 rounded-3xl border border-rose-200/80 space-y-4">
                <div className="flex items-center justify-between border-b border-rose-200/60 pb-3">
                  <h4 className="font-black text-sm text-rose-800 flex items-center gap-2">
                    <AlertCircle size={18} className="text-rose-600" />
                    พฤติกรรมเชิงลบ (ต้องเฝ้าระวัง)
                  </h4>
                  <span className="px-2.5 py-0.5 rounded-full bg-rose-600 text-white font-black text-xs">
                    พบ {inspectedRecord.undCount} / 10 ข้อ
                  </span>
                </div>
                <div className="space-y-3">
                  {behaviors.undesirable.map((cat, idx) => (
                    <div key={idx} className="bg-white p-3.5 rounded-2xl border border-rose-100 space-y-2">
                      <p className="text-xs font-black text-slate-700">{cat.cat}</p>
                      <div className="space-y-1.5">
                        {cat.items.map((item) => {
                          const isChecked =
                            inspectedRecord.undesirable.includes(item) ||
                            (item === 'ภาวะซึมเครียดและวิตกกังวล' && inspectedRecord.undesirable.includes('ภาวะซึมเศร้าและวิตกกังวล'));
                          return (
                            <div
                              key={item}
                              className={`flex items-center justify-between px-3 py-1.5 rounded-xl text-xs font-bold border ${
                                isChecked
                                  ? 'bg-rose-50 text-rose-800 border-rose-300'
                                  : 'bg-slate-50/60 text-slate-400 border-slate-100'
                              }`}
                            >
                              <span className="flex items-center gap-2">
                                {isChecked ? <AlertCircle size={14} className="text-rose-600 shrink-0" /> : <Minus size={14} className="text-slate-300 shrink-0" />}
                                {item}
                              </span>
                              {isChecked && <span className="text-[10px] font-black text-rose-600">! เฝ้าระวัง</span>}
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            </div>

            {/* ข้อเสนอแนะและแนวทางปฏิบัติการ */}
            <div className="bg-indigo-50/60 p-5 rounded-3xl border border-indigo-100 space-y-2">
              <p className="text-xs font-black text-indigo-800 flex items-center gap-2">
                <Lightbulb size={16} className="text-indigo-600" />
                บทสรุปและแนวทางดูแลช่วยเหลือ (Action Plan สำหรับ Superadmin & พี่เลี้ยง):
              </p>
              <p className="text-xs text-slate-700 leading-relaxed">
                {inspectedRecord.undCount === 0
                  ? `ผู้รับการประเมินมีจุดแข็งเชิงบวก ${inspectedRecord.desCount} ด้าน และไม่พบพฤติกรรมเสี่ยง ควรส่งเสริมให้เป็นแกนนำเยาวชน (Peer Leader) เพื่อสร้างแรงบันดาลใจในสถานศึกษา/ชุมชน`
                  : `พบพฤติกรรมที่ต้องเฝ้าระวัง ${inspectedRecord.undCount} ด้าน (${inspectedRecord.undesirable.join(', ')}) ควบคู่กับจุดแข็งเชิงบวก ${inspectedRecord.desCount} ด้าน ควรใช้จุดแข็งที่มีเป็นฐานในการปรับเปลี่ยนพฤติกรรมเชิงบวก (Positive Behavioral Intervention) และติดตามประเมินซ้ำอย่างใกล้ชิด`}
              </p>
            </div>

            <div className="flex justify-end gap-3 pt-2 border-t border-slate-100">
              <button
                onClick={() => {
                  setInspectingStudentId(null);
                  setInspectingRecordId(null);
                }}
                className="px-6 py-3 bg-slate-800 hover:bg-slate-700 text-white font-bold rounded-2xl text-xs transition"
              >
                ปิดหน้าต่างรายละเอียด
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

// SUPERADMIN DASHBOARD

// ==========================================
function SuperAdminDashboard({ users, st5Data, behaviorData, profile, triggerAlert, triggerConfirm, triggerDownloadConsentPdf }) {
  const [editingUser, setEditingUser] = useState(null);
  const [selectedUserId, setSelectedUserId] = useState<string | null>(null);
  const [selectedAffiliation, setSelectedAffiliation] = useState('all');
  const [dashboardSection, setDashboardSection] = useState<'overview' | 'behavior_report'>('overview');
  
  const displayUsers = profile.id === 'rung' ? users : users.filter(u => Array.isArray(profile.affiliation) ? profile.affiliation.includes(u.affiliation) : u.affiliation === profile.affiliation);
  const pendingAdmins = displayUsers.filter(u => u.role === 'admin' && u.status === 'pending');
  const selectedUser = users.find((u: any) => String(u.id) === String(selectedUserId));

  const availableAffiliations = useMemo(() => {
    const set = new Set<string>();
    const list = profile.id === 'rung'
      ? users.map((u: any) => u.affiliation)
      : (Array.isArray(profile.affiliation) ? profile.affiliation : [profile.affiliation]);
    
    list.filter(Boolean).forEach((item: any) => {
      if (Array.isArray(item)) {
        item.forEach(sub => { if (sub && String(sub).trim()) set.add(String(sub).trim()); });
      } else if (typeof item === 'string') {
        item.split(',').forEach(sub => { if (sub.trim()) set.add(sub.trim()); });
      }
    });
    return Array.from(set).sort((a, b) => a.localeCompare(b, 'th'));
  }, [profile, users]);

  const studentUsers = useMemo(() => {
    return displayUsers.filter(u => ['student', 'community', 'teacher'].includes(u.accountType));
  }, [displayUsers]);

  const approveAdmin = async (uid) => {
    await updateDoc(doc(db, 'artifacts', appId, 'public', 'data', 'users', uid), { status: 'approved' });
    syncToGoogleSheet('UPDATE_STATUS', { uid, status: 'approved' });
    triggerAlert('อนุมัติสิทธิ์การดูแลระบบให้คุณครูท่านนี้สำเร็จแล้วค่ะ ✦', 'success');
  };

  const toggleStatus = (uid, currentStatus, name) => {
    const newStatus = currentStatus === 'suspended' ? 'approved' : 'suspended';
    const actionName = currentStatus === 'suspended' ? 'ปลดระงับ' : 'ระงับ';
    
    triggerConfirm(`ต้องการ${actionName}สิทธิ์การใช้งานของ "${name}" ยืนยันหรือไม่?`, async () => {
      await updateDoc(doc(db, 'artifacts', appId, 'public', 'data', 'users', uid), { status: newStatus });
      syncToGoogleSheet('UPDATE_STATUS', { uid, status: newStatus });
      triggerAlert(`${actionName}สิทธิ์การใช้งานสำเร็จเรียบร้อย`, 'success');
    });
  };

  const handleSaveEdit = async (uid, updatedData) => {
    await updateDoc(doc(db, 'artifacts', appId, 'public', 'data', 'users', uid), updatedData);
    syncToGoogleSheet('EDIT_USER', { uid, ...updatedData });
    setEditingUser(null);
    triggerAlert('อัปเดตข้อมูลผู้ใช้งานและรหัสผ่านสำเร็จ ✦', 'success');
  };

  const deleteUser = (uid, name) => {
    triggerConfirm(`ลบผู้ใช้ "${name}" ออกจากระบบถาวร ยืนยันหรือไม่?`, async () => {
      await deleteDoc(doc(db, 'artifacts', appId, 'public', 'data', 'users', uid));
      syncToGoogleSheet('DELETE_USER', { uid });
      triggerAlert('ลบข้อมูลผู้ใช้งานเรียบร้อยแล้วค่ะ', 'success');
    }, 'danger');
  };

  return (
    <div className="space-y-6 md:space-y-8">
      {/* 🟢 แถบสลับโหมดสำหรับ Superadmin ในหน้าภาพรวมระบบ */}
      <div className="bg-white p-3 rounded-3xl shadow-sm border border-slate-100 flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2">
          <button
            onClick={() => { setDashboardSection('overview'); setSelectedUserId(null); }}
            className={`px-5 py-2.5 rounded-2xl text-xs md:text-sm font-bold transition-all flex items-center gap-2 ${
              dashboardSection === 'overview'
                ? 'bg-purple-600 text-white shadow-md shadow-purple-200'
                : 'bg-slate-50 text-slate-600 hover:bg-purple-50 hover:text-purple-700'
            }`}
          >
            <LayoutDashboard size={17} />
            ภาพรวมการติดตาม ST-5 & ประวัติพฤติกรรม
          </button>
          <button
            onClick={() => { setDashboardSection('behavior_report'); setSelectedUserId(null); }}
            className={`px-5 py-2.5 rounded-2xl text-xs md:text-sm font-bold transition-all flex items-center gap-2 ${
              dashboardSection === 'behavior_report'
                ? 'bg-emerald-600 text-white shadow-md shadow-emerald-200'
                : 'bg-emerald-50/70 text-emerald-700 hover:bg-emerald-100 border border-emerald-200'
            }`}
          >
            <ClipboardList size={17} />
            รายงานรายละเอียดการประเมินพฤติกรรม (เชิงบวก - เชิงลบ)
          </button>
        </div>
        <div className="flex items-center gap-3 ml-auto">
          <span className="text-[11px] font-bold text-slate-400 px-2 hidden sm:inline">
            ข้อมูลพฤติกรรมในระบบทั้งหมด: <strong className="text-emerald-600">{behaviorData.length} รายการ</strong>
          </span>
          <PrivacyToggleButton />
        </div>
      </div>

      {dashboardSection === 'behavior_report' ? (
        <SuperAdminBehaviorReportDashboard
          users={users}
          st5Data={st5Data}
          behaviorData={behaviorData}
          profile={profile}
          triggerAlert={triggerAlert}
          triggerConfirm={triggerConfirm}
        />
      ) : selectedUser ? (
        <AdminStudentDetail
          student={selectedUser}
          st5History={st5Data.filter(d => d.uid === selectedUser.id || d.userId === selectedUser.id || ((d.rawUserName || d.userName) && (d.rawUserName || d.userName) === (selectedUser.rawName || selectedUser.name)))}
          behaviorHistory={behaviorData.filter(d => isBehaviorForStudent(d, selectedUser))}
          onBack={() => setSelectedUserId(null)}
          triggerAlert={triggerAlert}
          triggerConfirm={triggerConfirm}
          triggerDownloadConsentPdf={triggerDownloadConsentPdf}
        />
      ) : (
        <>
      {/* 🟢 Popup Modal สำหรับแก้ไขข้อมูลผู้ใช้งาน */}
      {editingUser && (
        <EditUserModal 
          user={editingUser} 
          onClose={() => setEditingUser(null)} 
          onSave={handleSaveEdit} 
        />
      )}

      <div className="bg-white p-6 md:p-8 rounded-[2.5rem] shadow-sm border border-slate-100">
        <div className="flex flex-wrap items-center justify-between gap-3 mb-6">
          <h3 className="font-black text-xl text-orange-500 flex items-center gap-2"><Clock size={24}/> คำขออนุมัติสิทธิ์แอดมิน</h3>
          <PrivacyToggleButton />
        </div>
        {pendingAdmins.length === 0 ? (
          <p className="text-sm text-slate-400 bg-slate-50 p-6 rounded-2xl text-center border border-dashed border-slate-200">เรียบร้อยดี ไม่มีรายการค้างอนุมัติค่ะ</p>
        ) : (
          <ul className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {pendingAdmins.map((admin, idx) => (
              <li key={`admin-${admin.id}-${idx}`} className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4 p-5 border border-orange-100 rounded-2xl bg-orange-50/50">
                <div>
                  <span className="font-bold text-slate-800 text-base">{admin.name}</span>
                  <span className="text-xs font-medium text-orange-600 block mt-1 bg-white px-2 py-1 rounded-md inline-block shadow-sm">{admin.affiliation}</span>
                </div>
                <button onClick={() => approveAdmin(admin.id)} className="bg-orange-500 text-white px-5 py-2.5 text-sm font-bold rounded-xl hover:bg-orange-600 shadow-md transition w-full sm:w-auto">
                  อนุมัติ
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>

      {/* 📊 ระบบติดตาม จำแนก และเปรียบเทียบผลการประเมิน (Follow-up Tracker & Impact View) */}
      <FollowUpTrackerView 
        students={studentUsers}
        st5Data={st5Data}
        behaviorData={behaviorData}
        onSelectStudent={(id) => setSelectedUserId(id)}
        showAffiliation={true}
        availableAffiliations={availableAffiliations}
        selectedAffiliation={selectedAffiliation}
        onAffiliationChange={setSelectedAffiliation}
        title="ภาพรวมผลสัมฤทธิ์และการจำแนกการติดตามประเมินผล"
        subtitle="ระบบติดตามผลการคัดกรองสุขภาพจิต (ST-5) และประวัติการประเมินพฤติกรรม จำแนกตามรายการติดตามครั้งที่ สำหรับผู้ดูแลระบบสูงสุด"
      />

      <div className="bg-white p-6 md:p-8 rounded-[2.5rem] shadow-sm border border-slate-100">
        <div className="flex flex-wrap items-center justify-between gap-3 mb-6">
          <h3 className="font-black text-xl text-slate-800">จัดการผู้ใช้งานทั้งหมดในระบบ</h3>
          <PrivacyToggleButton />
        </div>
        
        {['superadmin', 'admin', 'user'].map(roleGroup => {
          const roleUsers = displayUsers.filter(u => u.role === roleGroup);
          if (roleUsers.length === 0) return null;

          return (
            <div key={roleGroup} className="mb-10 last:mb-0">
              <h4 className="font-bold text-lg mb-4 flex items-center gap-2 text-slate-700 border-b pb-2">
                {roleGroup === 'superadmin' && <span className="bg-amber-100 text-amber-600 p-1.5 rounded-lg"><Star size={18} /></span>}
                {roleGroup === 'admin' && <span className="bg-sky-100 text-sky-600 p-1.5 rounded-lg"><Shield size={18} /></span>}
                {roleGroup === 'user' && <span className="bg-teal-100 text-teal-600 p-1.5 rounded-lg"><Users size={18} /></span>}
                {roleGroup === 'superadmin' ? 'Superadmin (ผู้ดูแลระบบสูงสุด)' : roleGroup === 'admin' ? 'Admin (ผู้ดูแลระดับโรงเรียน)' : 'User (ผู้ใช้งานทั่วไป)'}
                <span className="text-xs font-bold text-slate-500 bg-slate-100 px-2.5 py-0.5 rounded-full ml-2">{roleUsers.length}</span>
              </h4>
              <div className="overflow-x-auto">
                <table className="w-full text-left text-sm min-w-[800px]">
                  <thead>
                    <tr className="border-b-2 border-slate-100 bg-slate-50/50">
                      <th className="p-4 font-bold text-slate-400 uppercase tracking-wider text-xs rounded-tl-xl">ผู้ใช้</th>
                      <th className="p-4 font-bold text-slate-400 uppercase tracking-wider text-xs">สังกัด</th>
                      <th className="p-4 font-bold text-slate-400 uppercase tracking-wider text-xs text-center">สถานะ</th>
                      <th className="p-4 font-bold text-slate-400 uppercase tracking-wider text-xs text-right rounded-tr-xl">จัดการข้อมูล</th>
                    </tr>
                  </thead>
                  <tbody>
                    {roleUsers.map((u, idx) => (
                      <tr key={`roleu-${u.id}-${idx}`} className="border-b border-slate-50 hover:bg-slate-50 transition">
                        <td className="p-4">
                          <p className="font-bold text-slate-700">{u.name}</p>
                          <p className="text-[10px] text-slate-400 font-mono mt-0.5">@{u.id}</p>
                          <span className={`text-[10px] font-bold px-2 py-0.5 rounded-md mt-1 inline-block ${
                            u.accountType === 'student' ? 'bg-indigo-50 text-indigo-500' :
                            u.accountType === 'teacher' ? 'bg-fuchsia-50 text-fuchsia-500' :
                            u.accountType === 'community' ? 'bg-emerald-50 text-emerald-500' :
                            'bg-slate-100 text-slate-500'
                          }`}>
                            {u.accountType === 'student' ? 'นักเรียน' : u.accountType === 'teacher' ? 'ครู' : u.accountType === 'community' ? 'ชุมชน' : u.accountType === 'admin' ? 'Admin' : 'Superadmin'}
                          </span>
                        </td>
                        <td className="p-4 text-xs text-slate-500 font-medium">{displayAffiliation(u.affiliation) || '-'}</td>
                        <td className="p-4 text-center">
                           <span className={`px-3 py-1 rounded-md text-[10px] font-bold uppercase tracking-wide border ${
                              u.status === 'approved' ? 'bg-teal-50 text-teal-600 border-teal-100' : 
                              u.status === 'suspended' ? 'bg-rose-50 text-rose-600 border-rose-100' : 
                              'bg-orange-50 text-orange-600 border-orange-100'
                           }`}>
                            {u.status === 'approved' ? 'อนุมัติแล้ว' : u.status === 'suspended' ? 'ระงับสิทธิ์' : 'รอตรวจสอบ'}
                          </span>
                        </td>
                        <td className="p-4 text-right">
                          {(u.role === 'user' || u.role === 'admin') ? (
                            <div className="flex items-center justify-end gap-2">
                              <button onClick={() => triggerDownloadConsentPdf(u)} className="text-purple-500 hover:bg-purple-50 px-3 py-1.5 rounded-lg text-xs font-bold transition flex items-center gap-1">
                                 <Download size={12}/> PDF
                              </button>
                              <button onClick={() => toggleStatus(u.id, u.status, u.name)} className={`${u.status === 'suspended' ? 'text-emerald-500 hover:bg-emerald-50' : 'text-amber-500 hover:bg-amber-50'} px-3 py-1.5 rounded-lg text-xs font-bold transition`}>
                                {u.status === 'suspended' ? 'ปลดระงับ' : 'ระงับ'}
                              </button>
                              <button onClick={() => setEditingUser(u)} className="text-sky-500 hover:bg-sky-50 px-3 py-1.5 rounded-lg text-xs font-bold transition">แก้ไข</button>
                              <button onClick={() => deleteUser(u.id, u.name)} className="text-rose-400 hover:text-white hover:bg-rose-500 px-3 py-1.5 rounded-lg text-xs font-bold transition">ลบ</button>
                            </div>
                          ) : <span className="text-xs text-slate-300 italic">ไม่สามารถแก้ไขได้</span>}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          );
        })}
      </div>
      </>
      )}
    </div>
  );
}

// 🟢 Component ย่อยสำหรับการแก้ไขข้อมูล User (แสดงเป็น Popup)
function EditUserModal({ user, onClose, onSave }) {
  const [formData, setFormData] = useState({
    name: user.rawName || user.name || '',
    accountType: user.accountType || 'student',
    affiliation: user.affiliation || '',
    status: user.status || 'approved',
    password: user.password || '',
    gender: user.gender || '',
    age: user.age || ''
  });

  const handleSave = () => {
    const role = getRoleFromAccountType(formData.accountType);
    onSave(user.id, { ...formData, role });
  };

  const inputClass = "w-full p-3.5 border border-slate-200 rounded-2xl focus:ring-4 focus:ring-purple-500/20 focus:border-purple-400 outline-none bg-slate-50 hover:bg-white transition-all text-sm font-medium text-slate-700";
  const labelClass = "block text-xs font-bold text-slate-500 mb-1.5 pl-1";

  return (
    <div className="fixed inset-0 z-[100] flex items-center justify-center p-4 bg-slate-900/50 backdrop-blur-sm animate-in fade-in duration-200">
      <div className="w-full max-w-md bg-white p-6 md:p-8 rounded-[2.5rem] shadow-2xl border border-slate-100 space-y-4 animate-in zoom-in-95 duration-300">
        <div className="flex justify-between items-center border-b pb-4 mb-2">
          <h4 className="text-lg font-black text-slate-800">✏️ แก้ไขข้อมูลผู้ใช้งาน</h4>
          <button onClick={onClose} className="text-slate-400 hover:text-rose-500 hover:bg-rose-50 p-1.5 rounded-full transition"><XCircle size={24} /></button>
        </div>
        
        <div className="space-y-4">
          <div>
            <label className={labelClass}>ชื่อ-นามสกุล</label>
            <input type="text" className={inputClass} value={formData.name} onChange={e => setFormData({...formData, name: e.target.value})} />
          </div>
          <div>
            <label className={labelClass}>รหัสผ่าน</label>
            <input type="text" className={inputClass} value={formData.password} onChange={e => setFormData({...formData, password: e.target.value})} placeholder="กำหนดรหัสผ่านใหม่" />
          </div>
          <div className="grid grid-cols-2 gap-4">
            <div>
              <label className={labelClass}>เพศ</label>
              <select className={inputClass} value={formData.gender} onChange={e => setFormData({...formData, gender: e.target.value})}>
                <option value="">ไม่ระบุ</option>
                <option value="ชาย">ชาย</option>
                <option value="หญิง">หญิง</option>
                <option value="อื่นๆ">อื่นๆ</option>
              </select>
            </div>
            <div>
              <label className={labelClass}>อายุ (ปี)</label>
              <input type="number" className={inputClass} value={formData.age} onChange={e => setFormData({...formData, age: e.target.value})} placeholder="เช่น 15" />
            </div>
          </div>
          <div>
            <label className={labelClass}>ประเภทบัญชี</label>
            <select className={inputClass} value={formData.accountType} onChange={e => {
              const newType = e.target.value;
              const newOpts = getAffiliationOptions(newType);
              setFormData({...formData, accountType: newType, affiliation: newOpts[0] || ''});
            }}>
              <option value="student">นักเรียน</option>
              <option value="community">คนในชุมชน</option>
              <option value="teacher">คุณครู</option>
              <option value="admin">ครู/ผู้รับผิดชอบ (Admin)</option>
            </select>
          </div>
          <div>
            <label className={labelClass}>สังกัด (ข้อมูลตามประเภทบัญชี)</label>
            <select className={inputClass} value={formData.affiliation} onChange={e => setFormData({...formData, affiliation: e.target.value})}>
              {getAffiliationOptions(formData.accountType).map((opt, idx) => <option key={idx} value={opt}>{opt}</option>)}
            </select>
          </div>
          <div>
            <label className={labelClass}>สถานะการเข้าใช้งาน</label>
            <select className={inputClass} value={formData.status} onChange={e => setFormData({...formData, status: e.target.value})}>
              <option value="approved">✅ อนุมัติแล้ว (ใช้งานได้ปกติ)</option>
              <option value="pending">⏳ รอตรวจสอบ</option>
              <option value="suspended">🚫 ระงับสิทธิ์ (ห้ามเข้าใช้)</option>
            </select>
          </div>
        </div>

        <div className="flex gap-3 mt-6 pt-5 border-t border-slate-100">
          <button onClick={onClose} className="flex-1 py-3.5 bg-slate-100 text-slate-500 rounded-2xl font-bold hover:bg-slate-200 transition text-sm">ยกเลิก</button>
          <button onClick={handleSave} className="flex-1 py-3.5 bg-purple-500 text-white rounded-2xl font-bold hover:bg-purple-600 transition shadow-lg shadow-purple-100 text-sm">บันทึกการแก้ไข</button>
        </div>
      </div>
    </div>
  );
}

// ==========================================
// SYNC DASHBOARD (ONLY FOR RUNG)
// ==========================================
function SyncDashboard({ triggerAlert, triggerConfirm, st5Data, behaviorData }) {
  const [isSyncing, setIsSyncing] = useState(false);
  const [logs, setLogs] = useState([]);

  const addLog = (message, type = 'info') => {
    const time = new Date().toLocaleTimeString('th-TH');
    setLogs(prev => [{ time, message, type }, ...prev]);
  };

  const handleSync = () => {
    triggerConfirm('ยืนยันการดึงข้อมูลจาก Google Sheets กลับเข้าระบบฐานข้อมูลหลัก?\n\n(ระบบจะอ่านข้อมูลจากชีตและนำข้อมูลที่ขาดหายไปมาเพิ่มอัตโนมัติ)', async () => {
      setIsSyncing(true);
      addLog('เริ่มต้นการเชื่อมต่อกับ Google Sheets API...', 'info');

      try {
        addLog('กำลังส่งคำร้องขอ (GET) ไปยัง Google Web App URL...', 'info');
        
        const response = await fetch(GAS_URL + "?action=sync", { 
           method: 'GET'
        });
        
        if(!response.ok) throw new Error(`HTTP Error: ${response.status}`);
        
        const text = await response.text();
        let result;
        try {
          result = JSON.parse(text);
        } catch (e) {
          console.error("Response is not JSON:", text);
          throw new Error('ข้อมูลตอบกลับไม่ใช่รูปแบบ JSON (โปรดตรวจสอบว่าได้อัปเดตโค้ด doGet ใน Apps Script และกด Deploy เป็น "เวอร์ชันใหม่" แล้วหรือไม่)');
        }
        
        addLog('เชื่อมต่อสำเร็จ ดาวน์โหลดข้อมูลจากชีตเรียบร้อย', 'success');

        // Process Users
        if (result.users && result.users.length > 0) {
           addLog(`พบข้อมูลผู้ใช้งาน ${result.users.length} รายการ กำลังตรวจสอบและอัปเดต...`, 'info');
           let addedUsers = 0;
           let updatedUsers = 0;
           for(let u of result.users) {
              if(!u.username) continue;
              // Prevent duplicate by forcing lowercase and trim on username which is the primary ID
              const uid = String(u.username).toLowerCase().trim();
              const docRef = doc(db, 'artifacts', appId, 'public', 'data', 'users', uid);
              const snap = await getDoc(docRef);
              
              let accType = 'student';
              if(u.accountType === 'ครู') accType = 'teacher';
              else if(u.accountType === 'ชุมชน') accType = 'community';
              else if(u.accountType === 'แอดมิน' || u.accountType === 'Admin' || String(u.role).toLowerCase() === 'admin') accType = 'admin';
              else if(u.accountType === 'ซุปเปอร์แอดมิน' || String(u.role).toLowerCase() === 'superadmin') accType = 'superadmin';

              const userData = {
                 username: uid,
                 name: u.name || '',
                 role: u.role ? u.role.toLowerCase() : 'user',
                 accountType: accType,
                 affiliation: u.affiliation || '',
                 status: u.status || 'approved',
                 password: u.password || '123', // ดึงรหัสผ่านจาก Sheet ถ้าไม่มีใช้ 123
                 createdAt: parseSheetDate(u.createdAt)
              };

              if(!snap.exists()) {
                 await setDoc(docRef, userData);
                 addedUsers++;
              } else {
                 // Update missing or changed fields from Sheet, including password
                 await updateDoc(docRef, {
                    name: userData.name,
                    accountType: userData.accountType,
                    affiliation: userData.affiliation,
                    role: userData.role,
                    status: userData.status,
                    password: userData.password
                 });
                 updatedUsers++;
              }
           }
           addLog(`ดึงข้อมูลผู้ใช้เพิ่มใหม่ ${addedUsers} รายการ, อัปเดตข้อมูลเดิม ${updatedUsers} รายการ`, 'success');
        }

        // Fetch all users mapping for references
        const usersSnap = await getDocs(collection(db, 'artifacts', appId, 'public', 'data', 'users'));
        const nameToUid = {};
        usersSnap.forEach(d => { nameToUid[d.data().name] = d.id });

        // Process ST5
        if (result.st5 && result.st5.length > 0) {
           addLog(`พบข้อมูลคัดกรอง ST-5 จำนวน ${result.st5.length} รายการ กำลังตรวจสอบและซิงก์...`, 'info');
           let addedSt5 = 0;
           for(let s of result.st5) {
               if(!s.timestamp || !s.userName) continue;
               const ts = parseSheetDate(s.timestamp);
               
               // ตรวจสอบข้อมูลซ้ำซ้อน
               const exist = st5Data.find(d => d.userName === s.userName && Math.abs(d.timestamp - ts) < 120000);
               if(!exist) {
                   const uid = nameToUid[s.userName] || `imported_${Date.now().toString().slice(-6)}`;
                   await addDoc(collection(db, 'artifacts', appId, 'public', 'data', 'st5'), {
                       uid: uid,
                       userName: s.userName,
                       answers: [0,0,0,0,0], // ไม่ได้เก็บรายข้อไว้ในชีต จำลองเป็น 0
                       score: Number(s.score) || 0,
                       level: s.level || '',
                       timestamp: ts,
                       suggestion: ''
                   });
                   addedSt5++;
               }
           }
           if(addedSt5 > 0) addLog(`ดึงข้อมูลประเมิน ST-5 ใหม่เพิ่มสำเร็จ ${addedSt5} รายการ`, 'success');
           else addLog(`ข้อมูล ST-5 เป็นปัจจุบันแล้ว`, 'success');
        }

        // Process Behaviors
        if (result.behaviors && result.behaviors.length > 0) {
           addLog(`พบข้อมูลพฤติกรรม จำนวน ${result.behaviors.length} รายการ กำลังตรวจสอบและซิงก์...`, 'info');
           let addedBeh = 0;
           for(let b of result.behaviors) {
               if(!b.timestamp || !b.targetName) continue;
               const ts = parseSheetDate(b.timestamp);
               
               const exist = behaviorData.find(d => d.targetName === b.targetName && Math.abs(d.timestamp - ts) < 120000);
               if(!exist) {
                   const uid = nameToUid[b.targetName] || `imported_${Date.now().toString().slice(-6)}`;
                   const des = b.desirable ? String(b.desirable).split(',').map(x=>x.trim()).filter(x=>x) : [];
                   const und = b.undesirable ? String(b.undesirable).split(',').map(x=>x.trim()).filter(x=>x) : [];
                   
                   await addDoc(collection(db, 'artifacts', appId, 'public', 'data', 'behaviors'), {
                       targetUid: uid,
                       targetName: b.targetName,
                       selections: { desirable: des, undesirable: und },
                       timestamp: ts
                   });
                   addedBeh++;
               }
           }
           if(addedBeh > 0) addLog(`ดึงข้อมูลพฤติกรรมใหม่เพิ่มสำเร็จ ${addedBeh} รายการ`, 'success');
           else addLog(`ข้อมูลพฤติกรรมเป็นปัจจุบันแล้ว`, 'success');
        }

        addLog('✨ อัปเดตข้อมูลทั้งหมดจาก Sheet เข้าสู่ฐานข้อมูลระบบหลักเรียบร้อยแล้ว!', 'success');
        triggerAlert('ดึงข้อมูลจาก Google Sheets ลงฐานข้อมูลสำเร็จแล้วค่ะ ✦', 'success');
        
      } catch (error) {
        console.error(error);
        addLog(`เกิดข้อผิดพลาด: ${error.message}`, 'error');
        triggerAlert('การซิงก์ข้อมูลล้มเหลว โปรดตรวจสอบ Logs', 'error');
      } finally {
        setIsSyncing(false);
      }
    });
  };

  return (
    <div className="space-y-6 md:space-y-8 animate-in fade-in">
      <div className="bg-white p-6 md:p-8 rounded-[2.5rem] shadow-sm border border-slate-100 flex flex-col md:flex-row justify-between items-start md:items-center gap-6">
        <div>
          <h2 className="text-2xl md:text-3xl font-black text-slate-800 flex items-center gap-3">
            <Database className="text-indigo-500" size={32}/> ระบบซิงโครไนซ์ข้อมูล
          </h2>
          <p className="text-slate-500 font-medium mt-2 leading-relaxed">
            ดึงข้อมูลสำรองจาก Google Sheets กลับมายังฐานข้อมูลระบบ <br className="hidden md:block"/>
            <span className="text-rose-600 text-[11px] bg-rose-50 px-3 py-1 rounded-md border border-rose-100 mt-2 inline-block font-bold">
              สิทธิ์พิเศษเฉพาะผู้ดูแลระบบ: Rung (Superadmin)
            </span>
          </p>
        </div>
        <button 
          onClick={handleSync}
          disabled={isSyncing}
          className="w-full md:w-auto bg-gradient-to-r from-indigo-500 to-purple-500 text-white px-8 py-4 rounded-2xl font-bold shadow-lg shadow-indigo-200 hover:opacity-90 transition-all disabled:opacity-50 disabled:cursor-not-allowed flex items-center justify-center gap-2"
        >
          {isSyncing ? <RefreshCw className="animate-spin" size={20} /> : <Download size={20} />}
          {isSyncing ? 'กำลังซิงก์ข้อมูล...' : 'เริ่มดึงข้อมูล (Sync)'}
        </button>
      </div>

      <div className="bg-slate-900 p-6 rounded-[2rem] shadow-inner border border-slate-800 min-h-[350px] flex flex-col">
        <h3 className="font-bold text-slate-300 text-sm mb-4 flex items-center gap-2 border-b border-slate-700 pb-4">
          <Terminal size={18} className="text-emerald-400"/> Terminal Logs (สถานะการซิงก์)
        </h3>
        <div className="flex-1 overflow-y-auto space-y-2.5 max-h-96 custom-scrollbar pr-2 font-mono text-xs">
          {logs.length === 0 ? (
            <p className="text-slate-600 italic">... รอการกดปุ่มเริ่มต้นคำสั่งซิงก์ข้อมูล ...</p>
          ) : (
            logs.map((log, idx) => (
              <div key={idx} className="flex items-start gap-3">
                <span className="text-slate-500 shrink-0">[{log.time}]</span>
                <span className={
                  log.type === 'error' ? 'text-rose-400' :
                  log.type === 'success' ? 'text-emerald-400' : 'text-sky-300'
                }>
                  {log.message}
                </span>
              </div>
            ))
          )}
        </div>
      </div>
    </div>
  );
}
// ==========================================
// EXECUTIVE ANALYTICS DASHBOARD - EXPANDED ACADEMIC LEVEL
// ==========================================
function ExecutiveAnalyticsDashboard({ users, st5Data, behaviorData, profile }) {
  const [selectedAffiliation, setSelectedAffiliation] = useState(profile.role === 'superadmin' ? 'all' : profile.affiliation);
  const [selectedUserFilter, setSelectedUserFilter] = useState('all');
  const [selectedSt5Round, setSelectedSt5Round] = useState<string>('latest'); // 'latest', '1', '2', '3', ...
  const [copiedSt5Summary, setCopiedSt5Summary] = useState(false);
  const [subTab, setSubTab] = useState('overview'); // overview, mental, behavior, policy
  const [selectedStudentForDetail, setSelectedStudentForDetail] = useState(null);
  const [viewingSt5Result, setViewingSt5Result] = useState(null);
  const [viewingBehaviorResult, setViewingBehaviorResult] = useState(null);

  const getSafeTs = (t: any): number => {
    if (!t) return 0;
    if (typeof t === 'number') return t;
    if (t?.toMillis && typeof t.toMillis === 'function') return t.toMillis();
    if (t?.seconds) return t.seconds * 1000;
    const d = new Date(t).getTime();
    return isNaN(d) ? 0 : d;
  };

  const baseStudents = users.filter(u => (['student', 'community'].includes(u.accountType) || u.role === 'user') && (profile.role === 'superadmin' || u.affiliation === profile.affiliation));

  const availableAffiliations = profile.role === 'superadmin' 
    ? [...new Set(baseStudents.map(u => u.affiliation).filter(Boolean))] 
    : [profile.affiliation];

  const studentsInAffiliation = selectedAffiliation === 'all'
    ? baseStudents
    : baseStudents.filter(u => u.affiliation === selectedAffiliation);

  const finalStudents = selectedUserFilter === 'all'
    ? studentsInAffiliation
    : studentsInAffiliation.filter(u => u.id === selectedUserFilter);

  const isIndividualMode = selectedUserFilter !== 'all';
  const individualUser = isIndividualMode ? finalStudents[0] : null;

  const handleAffiliationChange = (e) => {
    setSelectedAffiliation(e.target.value);
    setSelectedUserFilter('all');
  };

  const studentIds = new Set(finalStudents.map(u => u.id));
  const relevantSt5 = st5Data.filter(d => studentIds.has(d.uid) || studentIds.has(d.userId));
  const relevantBehaviors = behaviorData.filter(d => studentIds.has(d.targetUid));

  // จัดเรียง ST-5 ของแต่ละคนตามเวลาเก่า -> ใหม่ (index 0 = ครั้งที่ 1) และคำนวณจำนวนรอบสูงสุด
  const studentSt5Map = useMemo<Record<string, any[]>>(() => {
    const map: Record<string, any[]> = {};
    finalStudents.forEach(user => {
      const list = relevantSt5
        .filter(s => String(s.uid) === String(user.id) || String(s.userId) === String(user.id))
        .sort((a, b) => getSafeTs(a.timestamp) - getSafeTs(b.timestamp));
      map[user.id] = list;
    });
    return map;
  }, [finalStudents, relevantSt5]);

  const maxSt5Round = useMemo<number>(() => {
    const allLists: any[][] = Object.values(studentSt5Map);
    return allLists.reduce((max, arr) => Math.max(max, arr.length), 0);
  }, [studentSt5Map]);

  const st5RoundOptions = useMemo(() => {
    const allLists: any[][] = Object.values(studentSt5Map);
    const latestCount = allLists.filter(arr => arr.length > 0).length;
    const opts = [
      { value: 'latest', label: `ครั้งล่าสุดของแต่ละคน (${latestCount} คน)`, shortLabel: 'ครั้งล่าสุด', count: latestCount }
    ];
    for (let r = 1; r <= maxSt5Round; r++) {
      const cnt = allLists.filter(arr => arr.length >= r).length;
      opts.push({
        value: String(r),
        label: `ประเมิน ST-5 ครั้งที่ ${r}${r === 1 ? ' (แรกเริ่ม)' : ''} (${cnt} คน)`,
        shortLabel: `ครั้งที่ ${r}`,
        count: cnt
      });
    }
    return opts;
  }, [studentSt5Map, maxSt5Round]);

  useEffect(() => {
    if (selectedSt5Round !== 'latest' && !st5RoundOptions.some(o => o.value === selectedSt5Round)) {
      setSelectedSt5Round('latest');
    }
  }, [st5RoundOptions, selectedSt5Round]);

  const selectedRoundLabel =
    selectedSt5Round === 'latest'
      ? 'ครั้งล่าสุดของแต่ละคน'
      : `ประเมิน ST-5 ครั้งที่ ${selectedSt5Round}`;

  const usersWithSt5 = new Set(relevantSt5.map(d => d.uid || d.userId)).size;
  const coverageSt5 = finalStudents.length > 0 ? (usersWithSt5 / finalStudents.length) * 100 : 0;

  // Compile datasets for each student (อ้างอิงตามครั้งที่ประเมิน ST-5 ที่เลือก)
  const aggregatedData = finalStudents.map(user => {
    const uSt5 = studentSt5Map[user.id] || [];
    const targetSt5 =
      selectedSt5Round === 'latest'
        ? (uSt5.length > 0 ? uSt5[uSt5.length - 1] : null)
        : (uSt5[Number(selectedSt5Round) - 1] || null);
    const targetScore = targetSt5 !== null && targetSt5.score !== undefined ? Number(targetSt5.score) : null;
    const sleepScore = (targetSt5 && targetSt5.answers && targetSt5.answers.length > 0) ? Number(targetSt5.answers[0]) : null;

    const uBeh = relevantBehaviors.filter(b => b.targetUid === user.id);
    
    let totalBadBehaviors = 0;
    let totalGoodBehaviors = 0;
    let badCategories = {};
    let goodCategories = {};

    uBeh.forEach(beh => {
      if (beh.selections && beh.selections.undesirable) {
        totalBadBehaviors += beh.selections.undesirable.length;
        beh.selections.undesirable.forEach(item => { badCategories[item] = (badCategories[item] || 0) + 1; });
      }
      if (beh.selections && beh.selections.desirable) {
        totalGoodBehaviors += beh.selections.desirable.length;
        beh.selections.desirable.forEach(item => { goodCategories[item] = (goodCategories[item] || 0) + 1; });
      }
    });

    return { 
      uid: user.id, 
      name: user.name, 
      st5Score: targetScore, 
      sleepScore: sleepScore,
      riskGroup: targetScore !== null ? calculateST5(targetScore).risk : 'N/A', 
      totalBadBehaviors,
      totalGoodBehaviors,
      badCategories,
      goodCategories,
      affiliation: user.affiliation || 'ไม่ระบุสังกัด/สถานที่'
    };
  });

  const validForCorrelation = aggregatedData.filter(d => d.st5Score !== null);
  const evaluatedUsers = aggregatedData.filter(d => d.st5Score !== null || d.totalBadBehaviors > 0 || d.totalGoodBehaviors > 0);
  const totalEvaluated = evaluatedUsers.length;

  // --- EXECUTIVE KPIs ---
  const countHighStress = validForCorrelation.filter(d => ['High', 'Severe'].includes(d.riskGroup)).length;
  const pctHighStress = totalEvaluated ? ((countHighStress / totalEvaluated) * 100).toFixed(1) : '0';

  const countBehavior = (itemName, type = 'bad') => {
    let c = 0;
    aggregatedData.forEach(d => {
       if (type === 'bad' && d.badCategories[itemName]) c++;
       if (type === 'good' && d.goodCategories[itemName]) c++;
    });
    return c;
  };

  const usersWithBehaviors = aggregatedData.filter(d => d.totalBadBehaviors > 0 || d.totalGoodBehaviors > 0).length || 1; // prevent div/0
  const pctBullying = ((countBehavior("การใช้ความรุนแรงและรังแกกัน (Bullying)", 'bad') / usersWithBehaviors) * 100).toFixed(1);
  const pctGaming = ((countBehavior("การหมกมุ่นกับสื่อออนไลน์", 'bad') / usersWithBehaviors) * 100).toFixed(1);
  const pctTruancy = ((countBehavior("การหนีเรียน", 'bad') / usersWithBehaviors) * 100).toFixed(1);
  const pctSubstance = ((countBehavior("การใช้สารเสพติด", 'bad') / usersWithBehaviors) * 100).toFixed(1);

  // Well-being Score (0-100) : (Base 100 - Avg Stress Penalty) + (Avg Positive Behavior Bonus) - (Avg Negative Penalty)
  const avgSt5 = validForCorrelation.reduce((acc, val) => acc + val.st5Score, 0) / (totalEvaluated || 1);
  const avgGoodBeh = aggregatedData.reduce((acc, val) => acc + val.totalGoodBehaviors, 0) / (aggregatedData.length || 1);
  const avgBadBeh = aggregatedData.reduce((acc, val) => acc + val.totalBadBehaviors, 0) / (aggregatedData.length || 1);
  let wellbeingScore = 100 - (avgSt5 * 3.33) + (avgGoodBeh * 5) - (avgBadBeh * 8);
  wellbeingScore = Math.max(0, Math.min(100, wellbeingScore));

  // --- RADAR CHART DATA (POSITIVE BEHAVIORS) ---
  const posBehaviorsList = [
    "การใฝ่เรียนรู้", "การคิดวิเคราะห์", "การแก้ปัญหา", 
    "การควบคุมอารมณ์", "ความเห็นอกเห็นใจผู้อื่น", "ความภาคภูมิใจในตนเอง", 
    "ความรับผิดชอบและวินัย", "จิตสาธารณะ", "การดูแลสุขภาพกาย"
  ];
  
  const radarData = posBehaviorsList.map(item => ({
    subject: item.replace('การ', '').replace('ความ', ''), // Shorten labels
    A: countBehavior(item, 'good'),
    fullMark: usersWithBehaviors
  }));

  // --- NEGATIVE BEHAVIORS DATA ---
  const negBehaviorsList = [
    "การใช้ความรุนแรงและรังแกกัน (Bullying)", 
    "การก่อความเดือดร้อนรำคาญ",
    "การใช้สารเสพติด", 
    "การพนัน", 
    "พฤติกรรมทางเพศที่ไม่ปลอดภัย",
    "ภาวะซึมเศร้าและวิตกกังวล",
    "อารมณ์ฉุนเฉียวและก้าวร้าว",
    "การหนีเรียน", 
    "พฤติกรรมถดถอยในการเรียน",
    "การหมกมุ่นกับสื่อออนไลน์"
  ];

  const negativeChartData = negBehaviorsList.map(item => {
    let shortName = item;
    if (item === "การใช้ความรุนแรงและรังแกกัน (Bullying)") shortName = "Bullying";
    else if (item === "การก่อความเดือดร้อนรำคาญ") shortName = "เดือดร้อนรำคาญ";
    else if (item === "การใช้สารเสพติด") shortName = "สารเสพติด";
    else if (item === "การพนัน") shortName = "พนัน";
    else if (item === "พฤติกรรมทางเพศที่ไม่ปลอดภัย") shortName = "พฤติกรรมทางเพศ";
    else if (item === "ภาวะซึมเศร้าและวิตกกังวล") shortName = "ซึมเศร้า/วิตกกังวล";
    else if (item === "อารมณ์ฉุนเฉียวและก้าวร้าว") shortName = "ก้าวร้าว";
    else if (item === "การหนีเรียน") shortName = "หนีเรียน";
    else if (item === "พฤติกรรมถดถอยในการเรียน") shortName = "เรียนถดถอย";
    else if (item === "การหมกมุ่นกับสื่อออนไลน์") shortName = "ติดสื่อออนไลน์";
    
    return {
      name: shortName,
      count: countBehavior(item, 'bad')
    };
  }).sort((a, b) => b.count - a.count);

  const radarMaxPos = Math.max(...radarData.map(d => d.A));
  const radarDomainMax = radarMaxPos === 0 ? 1 : 'dataMax';

  // --- AI INSIGHTS ENGINE ---
  const generateAIInsights = () => {
    let insights = [];
    if (totalEvaluated < 5) return ["ข้อมูลยังไม่เพียงพอสำหรับการวิเคราะห์เชิงลึกด้วย AI (ต้องการข้อมูลอย่างน้อย 5 เคส)"];

    // Insight 1: Sleep vs Stress
    const poorSleepUsers = validForCorrelation.filter(u => u.sleepScore >= 2);
    if (poorSleepUsers.length > 0) {
      const highStressInPoorSleep = poorSleepUsers.filter(u => ['High', 'Severe'].includes(u.riskGroup)).length;
      const ratioPoorSleep = highStressInPoorSleep / poorSleepUsers.length;
      const ratioNormal = countHighStress / totalEvaluated;
      if (ratioPoorSleep > ratioNormal && ratioNormal > 0) {
        const multiplier = (ratioPoorSleep / ratioNormal).toFixed(1);
        insights.push(`นักเรียนที่มีปัญหาการนอนหลับ (ได้คะแนน ST-5 ข้อ 1 ระดับบ่อยครั้งขึ้นไป) มีความเสี่ยงที่จะเกิดภาวะเครียดสูงมากกว่ากลุ่มปกติถึง ${multiplier} เท่า ควรจัดให้มีการคัดกรองภาวะซึมเศร้าร่วมด้วย`);
      } else if (ratioPoorSleep > 0.5) {
        insights.push(`กว่า ${(ratioPoorSleep*100).toFixed(0)}% ของนักเรียนที่มีปัญหาการนอนหลับ มีภาวะเครียดในระดับสูง สะท้อนถึงปัญหาทางสรีรวิทยาที่กระทบต่อจิตใจโดยตรง`);
      }
    }

    // Insight 2: Physical Health vs Gaming/Stress
    const lowHealthUsers = aggregatedData.filter(u => !u.goodCategories["การดูแลสุขภาพกาย"]);
    if (lowHealthUsers.length > 0) {
      const gamingInLowHealth = lowHealthUsers.filter(u => u.badCategories["การหมกมุ่นกับสื่อออนไลน์"]).length;
      const pctGamingLowHealth = (gamingInLowHealth / lowHealthUsers.length) * 100;
      if (Number(pctGamingLowHealth) > Number(pctGaming) * 1.5 && Number(pctGaming) > 0) {
         insights.push(`พบความเชื่อมโยงน่าสนใจ: นักเรียนที่ขาดการดูแลสุขภาพกาย มีโอกาสที่จะมีพฤติกรรมติดเกม/สื่อออนไลน์ สูงถึง ${pctGamingLowHealth.toFixed(0)}% (สูงกว่าค่าเฉลี่ยปกติ)`);
      }
    }

    // Insight 3: Self-esteem vs Bullying
    const lowEsteemUsers = aggregatedData.filter(u => !u.goodCategories["ความภาคภูมิใจในตนเอง"]);
    const highEsteemUsers = aggregatedData.filter(u => u.goodCategories["ความภาคภูมิใจในตนเอง"]);
    
    let bullyLowEsteemRate = 0, bullyHighEsteemRate = 0;
    if (lowEsteemUsers.length > 0) bullyLowEsteemRate = lowEsteemUsers.filter(u => u.badCategories["การใช้ความรุนแรงและรังแกกัน (Bullying)"]).length / lowEsteemUsers.length;
    if (highEsteemUsers.length > 0) bullyHighEsteemRate = highEsteemUsers.filter(u => u.badCategories["การใช้ความรุนแรงและรังแกกัน (Bullying)"]).length / highEsteemUsers.length;

    if (bullyLowEsteemRate > bullyHighEsteemRate + 0.1) {
       insights.push(`ผู้เรียนที่ไม่มีบันทึก 'ความภาคภูมิใจในตนเอง (Self-esteem)' มีแนวโน้มเกี่ยวข้องกับพฤติกรรม Bullying มากกว่ากลุ่มที่เห็นคุณค่าในตนเอง (ชี้ให้เห็นว่าการเสริม Self-esteem คือปัจจัยปกป้องที่สำคัญ)`);
    }

    // Insight 4: Truancy Early Warning
    const truancyUsers = validForCorrelation.filter(u => u.badCategories["การหนีเรียน"]);
    const stressTruancy = truancyUsers.filter(u => ['High', 'Severe'].includes(u.riskGroup)).length;
    if (truancyUsers.length > 0 && stressTruancy / truancyUsers.length > 0.4) {
       insights.push(`Alert: ${(stressTruancy/truancyUsers.length*100).toFixed(0)}% ของกลุ่มเด็กหนีเรียน มีภาวะความเครียดวิกฤตซ่อนอยู่ การลงโทษทางวินัยอาจไม่ใช่วิธีแก้ปัญหา แต่ควรใช้ Psychological First Aid (PFA) แทน`);
    }

    if (insights.length === 0) {
      insights.push("ระดับสุขภาพจิตและพฤติกรรมของประชากรกลุ่มนี้ยังอยู่ในเกณฑ์ที่สอดคล้องกันและควบคุมได้ดี ไม่มีสัญญาณเตือนภัยที่น่ากังวลแบบก้าวกระโดด");
    }

    return insights;
  };

  const aiInsightTexts = useMemo(() => generateAIInsights(), [validForCorrelation.length, aggregatedData.length]);

  const chartDataRisk = [
    { name: 'เครียดน้อย (ปกติ)', count: aggregatedData.filter(d => d.riskGroup === 'Low').length, fill: '#10b981' }, // emerald-500
    { name: 'เครียดปานกลาง', count: aggregatedData.filter(d => d.riskGroup === 'Medium').length, fill: '#facc15' }, // yellow-400
    { name: 'เครียดสูง', count: aggregatedData.filter(d => d.riskGroup === 'High').length, fill: '#f97316' }, // orange-500
    { name: 'เครียดรุนแรง', count: aggregatedData.filter(d => d.riskGroup === 'Severe').length, fill: '#ef4444' }, // red-500
  ];

  const maxRisk = chartDataRisk.reduce((max, current) => current.count > max.count ? current : max, chartDataRisk[0]);
  const totalRisk = chartDataRisk.reduce((sum, current) => sum + current.count, 0);
  const maxRiskPct = totalRisk > 0 ? Math.round((maxRisk.count / totalRisk) * 100) : 0;
  const st5Interpretation = `การแปรผล: ส่วนใหญ่อยู่ในเกณฑ์ "${maxRisk?.name || 'ไม่มีข้อมูล'}" คิดเป็น ${maxRiskPct}% ของทั้งหมด`;

  const trendInterpretation = `การแปรผล: คะแนนความเครียดเฉลี่ยปัจจุบันอยู่ที่ ${avgSt5.toFixed(1)} คะแนน (จากเต็ม 15) ภาพรวมอยู่ในระดับ${avgSt5 > 7 ? 'ที่ควรเฝ้าระวัง' : 'ปกติ'}`;

  const maxPositive = radarData.reduce((max, current) => current.A > (max?.A || 0) ? current : max, radarData[0]);
  const positiveInterpretation = radarMaxPos === 0 
    ? 'การแปรผล: ปัจจุบันยังไม่พบข้อมูลพฤติกรรมเชิงบวก' 
    : `การแปรผล: จุดแข็งที่พบมากที่สุดคือ "${maxPositive?.subject || 'ไม่มีข้อมูล'}" ควรส่งเสริมเพื่อเป็นปัจจัยปกป้อง`;

  const maxNegative = negativeChartData[0];
  const negativeInterpretation = maxNegative?.count === 0 
    ? 'การแปรผล: ปัจจุบันยังไม่พบพฤติกรรมเสี่ยงที่ต้องเฝ้าระวัง' 
    : `การแปรผล: พฤติกรรมเสี่ยงที่พบสูงสุดคือ "${maxNegative?.name || 'ไม่มีข้อมูล'}" ควรมีมาตรการดูแลอย่างใกล้ชิด`;

  return (
    <div className="space-y-6 md:space-y-8 animate-in fade-in">
      {/* Header */}
      <div className="flex flex-col md:flex-row justify-between items-start md:items-end gap-4 border-b border-slate-200 pb-6">
        <div>
          <h2 className="text-2xl md:text-3xl font-black text-slate-800 flex items-center gap-3">
            <Brain className="text-pink-500" size={36}/> 
            Executive Dashboard
          </h2>
          <p className="text-slate-500 font-medium mt-2">
            ศูนย์บัญชาการข้อมูลสุขภาพจิตและพฤติกรรมเชิงลึกระดับนโยบาย
          </p>
        </div>
        <PrivacyToggleButton />
      </div>

      {/* FILTER SECTION */}
      <div className="bg-white p-5 md:p-6 rounded-[2.5rem] shadow-sm border border-slate-100 flex flex-col md:flex-row gap-4">
        {profile.role === 'superadmin' && (
          <div className="flex-1">
            <label className="block text-xs font-bold text-slate-500 mb-1.5 pl-1">ตัวกรองหน่วยงาน/สังกัด</label>
            <select 
              className="w-full p-3.5 border border-slate-200 rounded-2xl focus:ring-4 focus:ring-pink-500/20 focus:border-pink-400 outline-none bg-slate-50 hover:bg-white transition-all text-sm font-medium text-slate-700"
              value={selectedAffiliation}
              onChange={handleAffiliationChange}
            >
              <option value="all">✦ ภาพรวมประชากรทั้งหมด</option>
              {availableAffiliations.map((aff, idx) => <option key={idx} value={aff}>{aff}</option>)}
            </select>
          </div>
        )}
        <div className="flex-1">
          <label className="block text-xs font-bold text-slate-500 mb-1.5 pl-1">ตัวกรองครั้งที่ประเมินสุขภาพจิต (ST-5)</label>
          <select
            className="w-full p-3.5 border border-pink-200 rounded-2xl focus:ring-4 focus:ring-pink-500/20 focus:border-pink-400 outline-none bg-pink-50/40 hover:bg-white transition-all text-sm font-bold text-slate-700 cursor-pointer"
            value={selectedSt5Round}
            onChange={(e) => setSelectedSt5Round(e.target.value)}
          >
            {st5RoundOptions.map(opt => (
              <option key={opt.value} value={opt.value}>{opt.label}</option>
            ))}
          </select>
        </div>
        <div className="flex-1">
          <label className="block text-xs font-bold text-slate-500 mb-1.5 pl-1">ตัวกรองเจาะลึกรายบุคคล (Individual View)</label>
          <select 
            className="w-full p-3.5 border border-slate-200 rounded-2xl focus:ring-4 focus:ring-pink-500/20 focus:border-pink-400 outline-none bg-slate-50 hover:bg-white transition-all text-sm font-medium text-slate-700"
            value={selectedUserFilter}
            onChange={e => setSelectedUserFilter(e.target.value)}
          >
            <option value="all">✦ วิเคราะห์แบบประชากรกลุ่ม (Group Profiling)</option>
            {studentsInAffiliation.map((u, index) => <option key={`${u.id}-${index}`} value={u.id}>{u.name} (@{u.id})</option>)}
          </select>
        </div>
      </div>

      {/* SUB TABS NAVIGATION */}
      <div className="flex bg-slate-100 p-1.5 rounded-3xl w-fit max-w-full overflow-x-auto hide-scrollbar">
        <button onClick={() => setSubTab('overview')} className={`px-5 py-2.5 rounded-2xl text-xs font-bold transition-all whitespace-nowrap flex items-center gap-2 ${subTab === 'overview' ? 'bg-white shadow text-pink-500' : 'text-slate-500'}`}>
          <LayoutDashboard size={16}/> สรุปภาพรวม (KPIs)
        </button>
        <button onClick={() => setSubTab('mental')} className={`px-5 py-2.5 rounded-2xl text-xs font-bold transition-all whitespace-nowrap flex items-center gap-2 ${subTab === 'mental' ? 'bg-white shadow text-pink-500' : 'text-slate-500'}`}>
          <Activity size={16}/> สุขภาพจิต (Mental)
        </button>
        <button onClick={() => setSubTab('behavior')} className={`px-5 py-2.5 rounded-2xl text-xs font-bold transition-all whitespace-nowrap flex items-center gap-2 ${subTab === 'behavior' ? 'bg-white shadow text-pink-500' : 'text-slate-500'}`}>
          <Users size={16}/> พฤติกรรม (Behavior)
        </button>
        <button onClick={() => setSubTab('policy')} className={`px-5 py-2.5 rounded-2xl text-xs font-bold transition-all whitespace-nowrap flex items-center gap-2 ${subTab === 'policy' ? 'bg-white shadow text-pink-500' : 'text-slate-500'}`}>
          <Bot size={16}/> บทวิเคราะห์ AI & นโยบาย
        </button>
      </div>

      {/* TAB 1: EXECUTIVE KPIs (OVERVIEW) */}
      {subTab === 'overview' && (
        <div className="space-y-6 md:space-y-8 animate-in fade-in">
          {/* Top KPI Grid */}
          <div className="grid grid-cols-2 lg:grid-cols-6 gap-4">
            <div className="col-span-2 bg-gradient-to-br from-indigo-500 to-purple-600 p-6 rounded-[2rem] shadow-lg shadow-indigo-200 text-white flex flex-col justify-center">
              <p className="text-indigo-100 font-medium text-sm">Well-being Score (ดัชนีความสุขรวม)</p>
              <div className="flex items-end gap-2 mt-2">
                <p className="text-6xl font-black">{wellbeingScore.toFixed(0)}</p>
                <p className="text-xl font-bold mb-1 opacity-80">/ 100</p>
              </div>
              <p className="text-xs mt-3 text-indigo-100 bg-white/10 p-2 rounded-xl border border-white/20">คำนวณจากความเครียดเชิงลบและพฤติกรรมเชิงบวกสุทธิ</p>
            </div>

            <div className="bg-white p-5 rounded-[2rem] shadow-sm border border-slate-100 flex flex-col items-center justify-center text-center">
              <Users size={24} className="text-slate-400 mb-2"/>
              <p className="text-2xl font-black text-slate-700">{totalEvaluated}</p>
              <p className="text-[10px] font-bold text-slate-400 uppercase mt-1">ยอดคัดกรอง (คน)</p>
            </div>
            
            <div className="bg-white p-5 rounded-[2rem] shadow-sm border border-slate-100 flex flex-col items-center justify-center text-center border-b-4 border-b-rose-400">
              <Flame size={24} className="text-rose-400 mb-2"/>
              <p className="text-2xl font-black text-rose-500">{pctHighStress}%</p>
              <p className="text-[10px] font-bold text-slate-400 uppercase mt-1">เครียดสูง-วิกฤต</p>
            </div>

            <div className="bg-white p-5 rounded-[2rem] shadow-sm border border-slate-100 flex flex-col items-center justify-center text-center border-b-4 border-b-orange-400">
              <ShieldOff size={24} className="text-orange-400 mb-2"/>
              <p className="text-2xl font-black text-orange-500">{pctBullying}%</p>
              <p className="text-[10px] font-bold text-slate-400 uppercase mt-1">Bullying</p>
            </div>

            <div className="bg-white p-5 rounded-[2rem] shadow-sm border border-slate-100 flex flex-col items-center justify-center text-center border-b-4 border-b-sky-400">
              <Gamepad2 size={24} className="text-sky-400 mb-2"/>
              <p className="text-2xl font-black text-sky-500">{pctGaming}%</p>
              <p className="text-[10px] font-bold text-slate-400 uppercase mt-1">ติดเกม/สื่อ</p>
            </div>
            
            <div className="bg-white p-5 rounded-[2rem] shadow-sm border border-slate-100 flex flex-col items-center justify-center text-center border-b-4 border-b-amber-500">
              <Footprints size={24} className="text-amber-500 mb-2"/>
              <p className="text-2xl font-black text-amber-600">{pctTruancy}%</p>
              <p className="text-[10px] font-bold text-slate-400 uppercase mt-1">หนีเรียน</p>
            </div>
            
            <div className="bg-white p-5 rounded-[2rem] shadow-sm border border-slate-100 flex flex-col items-center justify-center text-center border-b-4 border-b-red-600">
              <AlertCircle size={24} className="text-red-500 mb-2"/>
              <p className="text-2xl font-black text-red-600">{pctSubstance}%</p>
              <p className="text-[10px] font-bold text-slate-400 uppercase mt-1">สารเสพติด</p>
            </div>
          </div>

          {/* AI Insights Highlights */}
          <div className="bg-gradient-to-r from-pink-50 to-purple-50 p-6 md:p-8 rounded-[2.5rem] border border-pink-100">
            <h3 className="font-black text-lg text-pink-700 flex items-center gap-2 mb-4">
              <Bot className="text-pink-500" size={24}/> AI Auto-Generated Insights (ข้อค้นพบอัตโนมัติ)
            </h3>
            <div className="space-y-3">
              {aiInsightTexts.map((text, i) => (
                <div key={i} className="flex gap-3 bg-white/60 p-4 rounded-2xl shadow-sm border border-white">
                  <Sparkles className="text-purple-400 shrink-0 mt-0.5" size={18} />
                  <p className="text-sm font-medium text-slate-700 leading-relaxed">{text}</p>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* TAB 2: MENTAL HEALTH */}
      {subTab === 'mental' && (
        <div className="space-y-6 md:space-y-8 animate-in fade-in">
           <div className="grid lg:grid-cols-2 gap-6">
              {/* ST-5 Bar Chart + Color-Coded Numeric Summary */}
              <div className="bg-white p-6 md:p-8 rounded-[2.5rem] shadow-sm border border-slate-100">
                <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
                  <div>
                    <h3 className="font-black text-base text-slate-800 flex items-center gap-2">
                      <BarChart3 className="text-teal-400"/> ST-5 Distribution (สรุปสุขภาพจิตแยกตามสี)
                    </h3>
                    <p className="text-xs text-slate-500 mt-0.5">
                      อ้างอิง: <strong className="text-pink-600">{selectedRoundLabel}</strong> • จำนวนผู้ประเมินทั้งหมด <strong className="text-slate-700">{totalRisk} คน</strong>
                    </p>
                  </div>
                  <div className="flex items-center gap-2 flex-wrap">
                    <select
                      value={selectedSt5Round}
                      onChange={(e) => setSelectedSt5Round(e.target.value)}
                      className="px-3 py-1.5 bg-pink-50 border border-pink-200 rounded-xl text-xs font-bold text-pink-700 outline-none focus:ring-2 focus:ring-pink-400 cursor-pointer"
                    >
                      {st5RoundOptions.map(opt => (
                        <option key={`mental-opt-${opt.value}`} value={opt.value}>{opt.label}</option>
                      ))}
                    </select>
                    <button
                      type="button"
                      onClick={() => {
                        const pct = (n: number) => (totalRisk > 0 ? ((n / totalRisk) * 100).toFixed(1) : '0.0');
                        const summaryText = [
                          `สรุปผลคัดกรอง ST-5 (${selectedRoundLabel}) รวม ${totalRisk} คน`,
                          `• สีเขียว (เครียดน้อย): ${chartDataRisk[0].count} คน (${pct(chartDataRisk[0].count)}%)`,
                          `• สีเหลือง (เครียดปานกลาง): ${chartDataRisk[1].count} คน (${pct(chartDataRisk[1].count)}%)`,
                          `• สีส้ม (เครียดสูง): ${chartDataRisk[2].count} คน (${pct(chartDataRisk[2].count)}%)`,
                          `• สีแดง (เครียดรุนแรง): ${chartDataRisk[3].count} คน (${pct(chartDataRisk[3].count)}%)`
                        ].join('\n');
                        if (navigator?.clipboard?.writeText) {
                          navigator.clipboard.writeText(summaryText).then(() => {
                            setCopiedSt5Summary(true);
                            setTimeout(() => setCopiedSt5Summary(false), 2000);
                          }).catch(() => {});
                        }
                      }}
                      className={`px-3 py-1.5 rounded-xl text-xs font-bold border transition flex items-center gap-1 cursor-pointer ${
                        copiedSt5Summary ? 'bg-emerald-50 text-emerald-700 border-emerald-200' : 'bg-slate-50 text-slate-600 border-slate-200 hover:bg-slate-100'
                      }`}
                    >
                      {copiedSt5Summary ? <Check size={13} /> : <Copy size={13} />}
                      {copiedSt5Summary ? 'คัดลอกแล้ว' : 'คัดลอกยอด'}
                    </button>
                  </div>
                </div>

                {/* การ์ดสรุปยอดจำนวนนักเรียนแต่ละสีอย่างชัดเจน */}
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 mb-5">
                  {[
                    { label: 'สีเขียว', sub: 'เครียดน้อย', count: chartDataRisk[0].count, box: 'bg-emerald-50 border-emerald-200', num: 'text-emerald-700', dot: 'bg-emerald-500' },
                    { label: 'สีเหลือง', sub: 'ปานกลาง', count: chartDataRisk[1].count, box: 'bg-amber-50 border-amber-200', num: 'text-amber-700', dot: 'bg-yellow-400' },
                    { label: 'สีส้ม', sub: 'เครียดสูง', count: chartDataRisk[2].count, box: 'bg-orange-50 border-orange-200', num: 'text-orange-700', dot: 'bg-orange-500' },
                    { label: 'สีแดง', sub: 'รุนแรง', count: chartDataRisk[3].count, box: 'bg-rose-50 border-rose-200', num: 'text-rose-700', dot: 'bg-red-500' },
                  ].map((c, idx) => {
                    const pct = totalRisk > 0 ? ((c.count / totalRisk) * 100).toFixed(1) : '0.0';
                    return (
                      <div key={idx} className={`p-3 rounded-2xl border ${c.box} flex flex-col justify-between`}>
                        <div className="flex items-center justify-between gap-1">
                          <span className="text-[11px] font-black text-slate-700 flex items-center gap-1.5">
                            <span className={`w-2.5 h-2.5 rounded-full ${c.dot}`} /> {c.label}
                          </span>
                          <span className="text-[10px] font-bold text-slate-500">{pct}%</span>
                        </div>
                        <div className="mt-1.5 flex items-baseline gap-1">
                          <span className={`text-2xl font-black leading-none ${c.num}`}>{c.count}</span>
                          <span className="text-[11px] font-bold text-slate-500">คน</span>
                        </div>
                        <span className="text-[10px] font-medium text-slate-500 mt-0.5">{c.sub}</span>
                      </div>
                    );
                  })}
                </div>

                <div className="h-56">
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart data={chartDataRisk} layout="vertical" margin={{ top: 0, right: 56, left: 0, bottom: 0 }}>
                      <XAxis type="number" hide />
                      <YAxis dataKey="name" type="category" axisLine={false} tickLine={false} fontSize={12} fontWeight="bold" fill="#64748b" width={115}/>
                      <Tooltip formatter={(val: any) => [`${val} คน`, 'จำนวนนักเรียน']} cursor={{fill: '#f8fafc'}} contentStyle={{borderRadius: '16px', border: 'none', boxShadow: '0 10px 15px -3px rgb(0 0 0 / 0.1)'}}/>
                      <Bar dataKey="count" radius={[0, 16, 16, 0]} barSize={26}>
                        {chartDataRisk.map((entry, index) => <Cell key={`cell-${index}`} fill={entry.fill} />)}
                        <LabelList dataKey="count" position="right" formatter={(v: any) => `${v} คน`} style={{ fill: '#334155', fontSize: 12, fontWeight: 800 }} />
                      </Bar>
                    </BarChart>
                  </ResponsiveContainer>
                </div>
                <p className="text-xs text-slate-500 text-center mt-2 px-2">แผนภูมิแสดงสัดส่วนและจำนวนนักเรียนในแต่ละระดับความเครียด ({selectedRoundLabel})</p>
                <div className="mt-4 p-4 bg-teal-50/50 rounded-2xl border border-teal-100">
                  <p className="text-sm font-medium text-teal-800">{st5Interpretation}</p>
                </div>
              </div>
              
              {/* Trend / Timeline Mockup (Using line chart of recent assessments) */}
              <div className="bg-white p-6 md:p-8 rounded-[2.5rem] shadow-sm border border-slate-100">
                <h3 className="font-black text-base text-slate-800 flex items-center gap-2 mb-6"><TrendingUp className="text-indigo-400"/> Stress Trend (แนวโน้มคะแนนเฉลี่ยล่าสุด)</h3>
                <div className="h-64 flex flex-col justify-center items-center bg-slate-50 rounded-2xl border border-slate-100">
                   {/* Normally we'd map timestamps to dates. For simplicity, just showing an area chart illustration */}
                   <ResponsiveContainer width="90%" height="80%">
                      <AreaChart data={[
                        { name: 'W1', score: 4 }, { name: 'W2', score: 6 }, { name: 'W3', score: 5 }, { name: 'W4', score: 8 }, { name: 'W5', score: avgSt5 }
                      ]}>
                        <defs>
                          <linearGradient id="colorScore" x1="0" y1="0" x2="0" y2="1">
                            <stop offset="5%" stopColor="#8b5cf6" stopOpacity={0.3}/>
                            <stop offset="95%" stopColor="#8b5cf6" stopOpacity={0}/>
                          </linearGradient>
                        </defs>
                        <XAxis dataKey="name" axisLine={false} tickLine={false} tick={{fontSize: 10, fill:'#94a3b8'}} />
                        <YAxis hide domain={[0, 15]}/>
                        <Tooltip contentStyle={{borderRadius: '12px', border: 'none'}}/>
                        <Area type="monotone" dataKey="score" stroke="#8b5cf6" strokeWidth={3} fillOpacity={1} fill="url(#colorScore)" />
                      </AreaChart>
                   </ResponsiveContainer>
                   <p className="text-[10px] text-slate-400 mt-2 font-bold">กราฟจำลองการเคลื่อนไหวของความเครียดในช่วง 5 ครั้งล่าสุด</p>
                </div>
                <div className="mt-4 p-4 bg-indigo-50/50 rounded-2xl border border-indigo-100">
                  <p className="text-sm font-medium text-indigo-800">{trendInterpretation}</p>
                </div>
              </div>
           </div>

           {/* High Risk Group List */}
           <div className="bg-rose-50 p-6 md:p-8 rounded-[2.5rem] border border-rose-100">
              <h3 className="font-black text-lg text-rose-700 flex items-center gap-2 mb-4"><ShieldAlert size={20}/> กลุ่มเสี่ยงสูง (High Risk Group - เฝ้าระวังพิเศษ)</h3>
              
              {(() => {
                const highRiskStudents = validForCorrelation.filter(d => ['High', 'Severe'].includes(d.riskGroup));
                if (highRiskStudents.length === 0) {
                  return <p className="text-rose-400 text-sm font-medium">ไม่พบผู้ประเมินที่อยู่ในเกณฑ์ความเสี่ยงสูง</p>;
                }
                
                // จัดกลุ่มตามสังกัด/สถานที่
                const grouped: Record<string, any[]> = highRiskStudents.reduce((acc: any, u) => {
                  const aff = u.affiliation || 'ไม่ระบุสังกัด/สถานที่';
                  if (!acc[aff]) acc[aff] = [];
                  acc[aff].push(u);
                  return acc;
                }, {});

                return (
                  <div className="space-y-6 max-h-96 overflow-y-auto custom-scrollbar pr-2">
                    {Object.entries(grouped).map(([affiliation, studentsList]) => (
                      <div key={affiliation} className="space-y-3">
                        {/* หัวข้อสังกัด */}
                        <div className="flex items-center gap-2 pb-1 border-b border-rose-100">
                          <span className="w-2.5 h-2.5 rounded-full bg-rose-500 animate-pulse"></span>
                          <h4 className="font-bold text-sm text-rose-800 tracking-tight flex items-center gap-2">
                            {affiliation}
                            <span className="text-xs bg-rose-200/50 text-rose-700 px-2 py-0.5 rounded-full font-black">
                              {studentsList.length} คน
                            </span>
                          </h4>
                        </div>
                        
                        {/* รายการผู้เรียนกลุ่มเสี่ยงสูง */}
                        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                          {studentsList.map((u, idx) => (
                            <div 
                              key={idx} 
                              onClick={() => setSelectedStudentForDetail(u)}
                              className="bg-white p-4 rounded-2xl shadow-sm border border-rose-100 flex justify-between items-center hover:border-rose-300 hover:shadow-md cursor-pointer transition-all transform hover:-translate-y-0.5"
                              title="คลิกเพื่อดูรายละเอียดการประเมิน"
                            >
                              <div>
                                <p className="font-bold text-slate-700 text-sm">{u.name}</p>
                                <div className="flex items-center gap-2 mt-1.5 flex-wrap">
                                  <span className={`text-[10px] font-bold px-2 py-0.5 rounded-md ${
                                    u.riskGroup === 'Severe' 
                                      ? 'bg-rose-100 text-rose-700 border border-rose-200' 
                                      : 'bg-amber-100 text-amber-700 border border-amber-200'
                                  }`}>
                                    ST-5: {u.st5Score} ({u.riskGroup === 'Severe' ? 'เครียดรุนแรง' : 'เครียดสูง'})
                                  </span>
                                  {u.totalBadBehaviors > 0 && (
                                    <span className="text-[10px] font-bold bg-orange-50 text-orange-600 px-2 py-0.5 rounded-md border border-orange-100">
                                      พฤติกรรมเสี่ยง: {u.totalBadBehaviors}
                                    </span>
                                  )}
                                </div>
                              </div>
                              <span className={`w-8 h-8 rounded-full flex items-center justify-center font-black text-xs ${
                                u.riskGroup === 'Severe'
                                  ? 'bg-rose-100 text-rose-600'
                                  : 'bg-amber-100 text-amber-600'
                              }`}>
                                !
                              </span>
                            </div>
                          ))}
                        </div>
                      </div>
                    ))}
                  </div>
                );
              })()}
           </div>
        </div>
      )}

      {/* TAB 3: BEHAVIOR */}
      {subTab === 'behavior' && (
        <div className="space-y-6 md:space-y-8 animate-in fade-in">
          <div className="grid lg:grid-cols-2 gap-6">
            
            {/* Radar Chart (Positive Behaviors) */}
            <div className="bg-white p-6 md:p-8 rounded-[2.5rem] shadow-sm border border-slate-100 flex flex-col items-center">
              <div className="w-full flex justify-between items-center mb-2">
                <h3 className="font-black text-base text-slate-800 flex items-center gap-2"><CheckCircle2 className="text-teal-400"/> Positive Behavior Radar</h3>
              </div>
              <p className="text-xs text-slate-400 w-full mb-4">จุดแข็งและศักยภาพของเป้าหมาย (Protective Factors)</p>
              
              <div className="w-full h-72">
                <ResponsiveContainer width="100%" height="100%">
                  <RadarChart cx="50%" cy="50%" outerRadius="70%" data={radarData}>
                    <PolarGrid stroke="#e2e8f0" />
                    <PolarAngleAxis dataKey="subject" tick={{ fill: '#64748b', fontSize: 10, fontWeight: 'bold' }} />
                    <PolarRadiusAxis angle={30} domain={[0, radarDomainMax]} tick={false} axisLine={false}/>
                    <Radar name="ความถี่พฤติกรรมเชิงบวก" dataKey="A" stroke="#14b8a6" fill="#14b8a6" fillOpacity={radarMaxPos === 0 ? 0 : 0.4} strokeOpacity={radarMaxPos === 0 ? 0 : 1} />
                    <Tooltip contentStyle={{borderRadius: '12px', border: 'none'}}/>
                  </RadarChart>
                </ResponsiveContainer>
              </div>
              <div className="w-full mt-4 p-4 bg-teal-50/50 rounded-2xl border border-teal-100">
                <p className="text-sm font-medium text-teal-800">{positiveInterpretation}</p>
              </div>
            </div>

            {/* Negative Behavior Heatmap/Bar */}
            <div className="bg-white p-6 md:p-8 rounded-[2.5rem] shadow-sm border border-slate-100">
               <h3 className="font-black text-base text-slate-800 flex items-center gap-2 mb-2"><AlertCircle className="text-rose-400"/> Negative Behavior Distribution</h3>
               <p className="text-xs text-slate-400 w-full mb-6">จัดอันดับความถี่ของพฤติกรรมเสี่ยงและปัญหา (Risk Factors)</p>
               
               <div className="space-y-4">
                  {negativeChartData.map((item, idx) => {
                    const maxCount = negativeChartData[0]?.count || 1;
                    const pct = (item.count / maxCount) * 100;
                    // Color Heatmap logic: Red for top, orange/amber for lower
                    let barColor = "bg-rose-500";
                    if (idx > 0 && pct < 70) barColor = "bg-orange-400";
                    if (idx > 2 && pct < 40) barColor = "bg-amber-300";
                    if (item.count === 0) barColor = "bg-slate-200";

                    return (
                      <div key={idx} className="relative">
                        <div className="flex justify-between text-xs font-bold text-slate-700 mb-1.5">
                          <span>{item.name}</span>
                          <span>{item.count} ครั้ง</span>
                        </div>
                        <div className="w-full h-3 bg-slate-100 rounded-full overflow-hidden">
                          <div className={`h-full ${barColor} rounded-full transition-all duration-1000`} style={{width: `${item.count === 0 ? 0 : pct}%`}}></div>
                        </div>
                      </div>
                    )
                  })}
               </div>
               <div className="mt-6 p-4 bg-rose-50/50 rounded-2xl border border-rose-100">
                  <p className="text-sm font-medium text-rose-800">{negativeInterpretation}</p>
               </div>
            </div>
          </div>
        </div>
      )}

      {/* TAB 4: POLICY & ACTION PLAN */}
      {subTab === 'policy' && (
        <div className="space-y-6 md:space-y-8 animate-in fade-in">
          {/* Executive Summary Report Card */}
          <div className="bg-white p-6 md:p-8 rounded-[2.5rem] shadow-sm border border-slate-100 space-y-4">
            <h3 className="font-black text-lg text-slate-800 flex items-center gap-2"><FileText className="text-indigo-400"/> {isIndividualMode ? 'รายงานการวิเคราะห์สรุปเคส (Case Formulation)' : 'รายงานสรุปผลสัมฤทธิ์ทางการประเมินผู้บริหาร'}</h3>
            
            <div className="grid grid-cols-1 md:grid-cols-2 gap-8">
              <div className="space-y-3.5 text-xs text-slate-600 leading-relaxed">
                <p className="font-bold text-sm text-slate-700">✦ สรุปประเด็นข้อค้นพบสำคัญ (Key Findings):</p>
                {isIndividualMode ? (
                  <ul className="space-y-2.5 list-decimal pl-4">
                    <li><strong>ภาพรวมความเครียด (ST-5):</strong> ผลประเมินล่าสุดของนักเรียนอยู่เกณฑ์ <strong>"{aggregatedData[0]?.riskGroup}"</strong> (ระดับคะแนน {aggregatedData[0]?.st5Score}) ซึ่งสะท้อนถึงสภาวะอารมณ์ในปัจจุบัน</li>
                    <li><strong>พฤติกรรมเฝ้าระวังสะสม:</strong> พบรายการพฤติกรรมที่ต้องเฝ้าระวังรวม <strong>{aggregatedData[0]?.totalBadBehaviors} รายการ</strong> จากการประเมินในระบบ</li>
                  </ul>
                ) : (
                  <ul className="space-y-2.5 list-decimal pl-4">
                    <li><strong>Well-being Score:</strong> ดัชนีความสุขมวลรวมประชากรอยู่ที่ <strong>{wellbeingScore.toFixed(0)}/100</strong> คะแนน</li>
                    <li><strong>Coverage Analysis:</strong> อัตราการคัดกรองด้วยแบบประเมิน ST-5 อยู่ที่ <strong>{coverageSt5.toFixed(1)}%</strong></li>
                    <li><strong>High Risk Ratio:</strong> มีกลุ่มที่เผชิญความเครียดสูงถึงวิกฤต จำนวน {countHighStress} ราย (คิดเป็น {pctHighStress}%) ซึ่งต้องได้รับการดูแลอย่างเร่งด่วน</li>
                  </ul>
                )}
              </div>
              
              <div className="space-y-3.5 text-xs text-slate-600 leading-relaxed">
                <p className="font-bold text-sm text-slate-700">✦ {isIndividualMode ? 'ข้อเสนอแนะการช่วยเหลือ (Intervention Guidelines):' : 'ข้อเสนอแนะเชิงนโยบาย (Policy Recommendations):'}</p>
                {isIndividualMode ? (
                  <ul className="space-y-2.5 list-disc pl-4">
                    <li><strong>รับฟังอย่างตั้งใจ:</strong> เปิดโอกาสให้นักเรียนระบายความรู้สึกในพื้นที่ที่ปลอดภัย ปราศจากการตัดสินหรือการตำหนิ (Non-judgmental approach)</li>
                    <li><strong>ปรับพฤติกรรมผ่านกิจกรรม:</strong> ดึงจุดเด่นพฤติกรรมเชิงบวกของเด็กมาเป็นตัวตั้ง เพื่อสร้าง Self-esteem ทดแทนปัญหาเดิม</li>
                  </ul>
                ) : (
                  <ul className="space-y-2.5 list-disc pl-4">
                    <li><strong>นโยบายเยียวยาเชิงบวกเป็นมิตร:</strong> มุ่งเน้นการสร้างเสริมพฤติกรรมพึงประสงค์ (Positive Behavioral Intervention) มากกว่าการลงโทษ</li>
                    <li><strong>Early Warning System:</strong> ให้ความสำคัญกับการสังเกตพฤติกรรม "หนีเรียน" และ "ติดสื่อ" เป็นตัวบ่งชี้ความเครียดแฝงเพื่อเข้าแทรกแซงล่วงหน้า</li>
                  </ul>
                )}
              </div>
            </div>
          </div>

          {/* Action Plans */}
          <div className="bg-white p-6 md:p-8 rounded-[2.5rem] shadow-sm border border-slate-100 space-y-6">
            <h3 className="font-black text-lg text-slate-800 flex items-center gap-2"><BookOpen className="text-purple-400"/> {isIndividualMode ? 'แผนปฏิบัติการดูแลรายบุคคล (Individualized Action Plan)' : 'แผนปฏิบัติการตามกรอบเวลา (Mini Flag Ship Satun Action Plan)'}</h3>
            
            <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
              <div className="bg-teal-50/50 p-6 rounded-3xl border border-teal-100/50 space-y-3">
                <div className="w-10 h-10 bg-teal-100 text-teal-600 rounded-xl flex items-center justify-center">
                  <Star size={20}/>
                </div>
                <h4 className="font-bold text-teal-800 text-sm">ระยะสั้น (1 เดือน)</h4>
                <p className="text-xs text-slate-600 leading-relaxed">
                  {isIndividualMode
                    ? "ครูประจำชั้นจัดเวลาพูดคุยสอบถามสารทุกข์สุกดิบอย่างน้อย 1 ครั้ง/สัปดาห์ พร้อมทำความเข้าใจเงื่อนไขแวดล้อมที่ส่งผลต่ออารมณ์ในปัจจุบัน"
                    : "เร่งคัดกรองให้ครบถ้วน 100% ทั่วถึงกลุ่มที่ข้อมูลสูญหาย จัดตั้งระบบ Triage คัดแยก และส่งทีมครูเข้าดูแลใกล้ชิดรายบุคคลกับกลุ่มเสี่ยงรุนแรงทันที"}
                </p>
              </div>

              <div className="bg-indigo-50/50 p-6 rounded-3xl border border-indigo-100/50 space-y-3">
                <div className="w-10 h-10 bg-indigo-100 text-indigo-600 rounded-xl flex items-center justify-center">
                  <Sparkles size={20}/>
                </div>
                <h4 className="font-bold text-indigo-800 text-sm">ระยะกลาง (3-6 เดือน)</h4>
                <p className="text-xs text-slate-600 leading-relaxed">
                  {isIndividualMode
                    ? "ประเมิน ST-5 ซ้ำเพื่อดูแนวโน้ม หากระดับความเครียดยังคงอยู่ในเกณฑ์วิกฤต (>=8) ให้พิจารณาส่งต่อข้อมูลให้ทีมงานสาธารณสุขระดับชุมชน"
                    : "จัดอบรมเชิงปฏิบัติการพัฒนาทักษะชีวิต (Life Skills) ควบคุมสมาธิ และการผ่อนคลายความตึงเครียดร่วมกับกิจกรรมชุมชน เน้นกลุ่มเปราะบาง"}
                </p>
              </div>

              <div className="bg-purple-50/50 p-6 rounded-3xl border border-purple-100/50 space-y-3">
                <div className="w-10 h-10 bg-purple-100 text-purple-600 rounded-xl flex items-center justify-center">
                  <HelpCircle size={20}/>
                </div>
                <h4 className="font-bold text-purple-800 text-sm">ระยะยาว (1 ปี)</h4>
                <p className="text-xs text-slate-600 leading-relaxed">
                  {isIndividualMode
                    ? "สร้างความภาคภูมิใจในตนเอง (Self-esteem) สนับสนุนให้ค้นพบศักยภาพ และดึงศักยภาพนั้นมาใช้ให้เกิดประโยชน์ในระดับโรงเรียน"
                    : "พัฒนานวัตกรรมส่งต่อข้อมูลเชิงระบาดวิทยาถาวร เพื่อประเมินดัชนีชี้วัดความสุขมวลรวม (Well-being Score) ของประชากรในโครงการระยะยาว"}
                </p>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* POPUP MODAL: รายละเอียดกลุ่มเฝ้าระวังพิเศษ (High Risk Student Detail) */}
      {selectedStudentForDetail && (
        <div className="fixed inset-0 z-40 flex items-center justify-center p-4 bg-slate-900/50 backdrop-blur-sm animate-in fade-in duration-200 overflow-y-auto text-left">
          <div className="relative w-full max-w-4xl bg-white border-2 border-rose-100 p-6 md:p-8 rounded-[2.5rem] shadow-2xl space-y-6 my-8 max-h-[90vh] overflow-y-auto custom-scrollbar animate-in zoom-in-95 duration-300">
            {/* Close button */}
            <button 
              onClick={() => setSelectedStudentForDetail(null)} 
              className="absolute top-4 right-4 p-2 text-slate-400 hover:text-rose-500 hover:bg-rose-50 rounded-full transition-all"
            >
              <XCircle size={28} />
            </button>

            {/* Header */}
            <div className="flex items-center gap-4 border-b pb-4">
              <div className="w-14 h-14 bg-gradient-to-br from-rose-100 to-rose-200 text-rose-600 rounded-full flex items-center justify-center text-xl font-black shadow-inner border border-rose-200">
                {selectedStudentForDetail.name.charAt(0)}
              </div>
              <div>
                <div className="flex items-center gap-2">
                  <h4 className="font-black text-xl text-slate-800">{selectedStudentForDetail.name}</h4>
                  <span className="text-[10px] font-bold bg-rose-100 text-rose-700 px-2.5 py-0.5 rounded-full border border-rose-200">กลุ่มเฝ้าระวังพิเศษ</span>
                </div>
                <p className="text-xs text-slate-500 mt-1.5">
                  ID: {selectedStudentForDetail.uid} • สังกัด: {selectedStudentForDetail.affiliation}
                </p>
              </div>
            </div>

            {/* รายละเอียดคำตอบรายข้อล่าสุดตามเกณฑ์ประเมินสำหรับแอดมิน */}
            {(() => {
              const uSt5 = [...st5Data.filter((d: any) => d.uid === selectedStudentForDetail.uid || d.userId === selectedStudentForDetail.uid)].sort((a: any, b: any) => new Date(b.timestamp).getTime() - new Date(a.timestamp).getTime());
              if (uSt5.length === 0) return null;
              const latest = uSt5[0];
              const status = calculateST5(latest.score);

              return (
                <div className="bg-slate-50 p-5 rounded-3xl border border-slate-100 space-y-4">
                  <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
                    <div className="flex items-center gap-2">
                      <span className="w-3 h-3 rounded-full bg-purple-500 animate-pulse animate-duration-1000"></span>
                      <h5 className="font-black text-sm text-slate-800">
                        วิเคราะห์คำตอบรายข้อล่าสุด (ประเมินเมื่อ {new Date(latest.timestamp).toLocaleDateString('th-TH')})
                      </h5>
                    </div>
                    <div className="flex items-center gap-2">
                      <span className={`px-3 py-1 rounded-full text-xs font-black border shadow-sm ${status.color}`}>
                        คะแนนรวม: {latest.score} แต้ม ({status.level})
                      </span>
                    </div>
                  </div>

                  {latest.answers && latest.answers.length > 0 ? (
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                      {/* กลุ่มที่ไม่ผ่านเกณฑ์ (ความเสี่ยงสูง) */}
                      <div className="bg-rose-50/50 p-4 rounded-2xl border border-rose-100/50 space-y-3">
                        <div className="flex items-center gap-2 text-rose-700 font-bold text-xs pb-1 border-b border-rose-100">
                          <AlertCircle size={15} />
                          <span>ไม่ผ่านเกณฑ์ (มีอาการบ่อยครั้ง - เป็นประจำ)</span>
                          <span className="ml-auto bg-rose-100 text-rose-800 px-2 py-0.5 rounded-full text-[10px] font-black">
                            {st5Questions.filter((_, idx) => (latest.answers[idx] !== undefined ? latest.answers[idx] : 0) >= 2).length} ข้อ
                          </span>
                        </div>
                        <div className="space-y-2">
                          {st5Questions.map((q, idx) => {
                            const val = latest.answers[idx] !== undefined ? latest.answers[idx] : 0;
                            if (val < 2) return null;
                            const optLabel = st5Options.find(o => o.value === val)?.label || `คะแนน ${val}`;
                            return (
                              <div key={idx} className="bg-white p-3 rounded-xl border border-rose-100 flex items-start gap-2 text-xs">
                                <span className="w-5 h-5 rounded-full bg-rose-100 text-rose-700 flex items-center justify-center font-black shrink-0 text-[10px]">{idx + 1}</span>
                                <div className="space-y-0.5">
                                  <p className="font-bold text-slate-700 leading-snug">{q}</p>
                                  <p className="text-rose-600 font-semibold text-[10px]">ระดับอาการ: {optLabel}</p>
                                </div>
                              </div>
                            );
                          })}
                          {st5Questions.filter((_, idx) => (latest.answers[idx] !== undefined ? latest.answers[idx] : 0) >= 2).length === 0 && (
                            <p className="text-xs text-rose-400 italic text-center py-2">ไม่มีข้อที่ไม่ผ่านเกณฑ์ประเมิน</p>
                          )}
                        </div>
                      </div>

                      {/* กลุ่มที่ผ่านเกณฑ์ (ปกติ) */}
                      <div className="bg-teal-50/50 p-4 rounded-2xl border border-teal-100/50 space-y-3">
                        <div className="flex items-center gap-2 text-teal-700 font-bold text-xs pb-1 border-b border-teal-100">
                          <CheckCircle2 size={15} />
                          <span>ผ่านเกณฑ์ (ปกติ - มีอาการบางครั้ง)</span>
                          <span className="ml-auto bg-teal-100 text-teal-800 px-2 py-0.5 rounded-full text-[10px] font-black">
                            {st5Questions.filter((_, idx) => (latest.answers[idx] !== undefined ? latest.answers[idx] : 0) < 2).length} ข้อ
                          </span>
                        </div>
                        <div className="space-y-2">
                          {st5Questions.map((q, idx) => {
                            const val = latest.answers[idx] !== undefined ? latest.answers[idx] : 0;
                            if (val >= 2) return null;
                            const optLabel = st5Options.find(o => o.value === val)?.label || `คะแนน ${val}`;
                            return (
                              <div key={idx} className="bg-white p-3 rounded-xl border border-teal-100 flex items-start gap-2 text-xs opacity-90">
                                <span className="w-5 h-5 rounded-full bg-teal-100 text-teal-700 flex items-center justify-center font-black shrink-0 text-[10px]">{idx + 1}</span>
                                <div className="space-y-0.5">
                                  <p className="font-bold text-slate-700 leading-snug">{q}</p>
                                  <p className="text-teal-600 font-semibold text-[10px]">ระดับอาการ: {optLabel}</p>
                                </div>
                              </div>
                            );
                          })}
                          {st5Questions.filter((_, idx) => (latest.answers[idx] !== undefined ? latest.answers[idx] : 0) < 2).length === 0 && (
                            <p className="text-xs text-teal-400 italic text-center py-2">ไม่มีข้อที่ผ่านเกณฑ์ประเมิน</p>
                          )}
                        </div>
                      </div>
                    </div>
                  ) : (
                    <div className="p-4 bg-white rounded-2xl border border-slate-100 text-center">
                      <p className="text-xs text-slate-500 font-medium">
                        ข้อมูลนี้ถูกนำเข้าด้วยคะแนนรวมความเครียด <span className="font-black text-rose-600">{latest.score} แต้ม</span> (ไม่ได้ระบุรายละเอียดรายข้อในฐานข้อมูลหลัก)
                      </p>
                      <p className="text-[11px] text-slate-400 mt-1">
                        ข้อแนะนำเบื้องต้น: สภาวะโดยทั่วไปเข้าเกณฑ์ความเสี่ยงวิกฤต ควรประสานส่งต่อตามนโยบายสุขภาพจิต
                      </p>
                    </div>
                  )}
                </div>
              );
            })()}

            {/* Content body */}
            <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
              {/* Column 1: ST-5 History */}
              <div className="space-y-4">
                <h5 className="font-black text-sm text-slate-700 flex items-center gap-2 border-b pb-2">
                  <HeartPulse size={18} className="text-pink-500" /> ประวัติประเมินสุขภาพจิต (ST-5)
                </h5>
                <div className="space-y-3 max-h-[350px] overflow-y-auto pr-1">
                  {(() => {
                    const uSt5 = [...st5Data.filter((d: any) => d.uid === selectedStudentForDetail.uid || d.userId === selectedStudentForDetail.uid)].sort((a: any, b: any) => new Date(b.timestamp).getTime() - new Date(a.timestamp).getTime());
                    if (uSt5.length === 0) return <p className="text-slate-400 text-xs py-4 text-center">ไม่พบข้อมูลประเมินสุขภาพจิต</p>;
                    return uSt5.map((item: any, idx: number) => {
                      const status = calculateST5(item.score);
                      return (
                        <div key={`${item.id}-${idx}`} className="p-4 border border-slate-100 rounded-2xl bg-slate-50/50 flex justify-between items-center gap-3">
                          <div>
                            <p className="text-xs font-bold text-slate-600">ครั้งที่ {uSt5.length - idx}</p>
                            <p className="text-[10px] text-slate-400 mt-0.5">{new Date(item.timestamp).toLocaleDateString('th-TH')}</p>
                          </div>
                          <div className="flex items-center gap-2">
                            <button 
                              onClick={() => setViewingSt5Result({ score: item.score, answers: item.answers, ...status })}
                              className="text-[10px] bg-white text-purple-600 px-2.5 py-1 border border-purple-200 rounded-full hover:bg-purple-50 transition font-bold shadow-sm"
                            >
                              ดูแนวทาง
                            </button>
                            <span className={`px-3 py-1 rounded-full text-[10px] font-bold border shadow-sm ${status.color}`}>
                              {status.level} ({item.score} แต้ม)
                            </span>
                          </div>
                        </div>
                      );
                    });
                  })()}
                </div>
              </div>

              {/* Column 2: Behavior History */}
              <div className="space-y-4">
                <h5 className="font-black text-sm text-slate-700 flex items-center gap-2 border-b pb-2">
                  <ClipboardList size={18} className="text-teal-500" /> ประวัติพฤติกรรม (Behavioral Log)
                </h5>
                <div className="space-y-3 max-h-[350px] overflow-y-auto pr-1">
                  {(() => {
                    const uBeh = [...behaviorData.filter((d: any) => d.targetUid === selectedStudentForDetail.uid)].sort((a: any, b: any) => new Date(b.timestamp).getTime() - new Date(a.timestamp).getTime());
                    if (uBeh.length === 0) return <p className="text-slate-400 text-xs py-4 text-center">ไม่พบข้อมูลประวัติพฤติกรรม</p>;
                    return uBeh.map((item: any, idx: number) => (
                      <div key={`beh-${item.id}-${idx}`} className="p-4 border border-slate-100 rounded-2xl bg-slate-50/50 flex justify-between items-center gap-3">
                        <div>
                          <p className="text-xs font-bold text-slate-600">ประเมินเมื่อ {new Date(item.timestamp).toLocaleDateString('th-TH')}</p>
                          <p className="text-[10px] text-slate-400 mt-0.5">โดยครู/ผู้รับผิดชอบ</p>
                        </div>
                        <div className="flex items-center gap-2">
                          <button 
                            onClick={() => setViewingBehaviorResult(item.selections)}
                            className="text-[10px] bg-white text-teal-600 px-2.5 py-1 border border-teal-200 rounded-full hover:bg-teal-50 transition font-bold shadow-sm"
                          >
                            ดูข้อเสนอแนะ
                          </button>
                          <div className="flex gap-1">
                            {item.selections?.undesirable?.length > 0 && (
                              <span className="bg-rose-50 border border-rose-100 text-rose-700 font-bold text-[9px] px-1.5 py-0.5 rounded">
                                เสี่ยง {item.selections.undesirable.length}
                              </span>
                            )}
                            {item.selections?.desirable?.length > 0 && (
                              <span className="bg-teal-50 border border-teal-100 text-teal-700 font-bold text-[9px] px-1.5 py-0.5 rounded">
                                บวก {item.selections.desirable.length}
                              </span>
                            )}
                          </div>
                        </div>
                      </div>
                    ));
                  })()}
                </div>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* ST-5 nested modal overlay */}
      {viewingSt5Result && (
        <ST5ResultModal result={viewingSt5Result} isTeacherView={true} onSummaryClose={() => setViewingSt5Result(null)} />
      )}

      {/* Behavior nested modal overlay */}
      {viewingBehaviorResult && (
        <BehaviorResultSummary selections={viewingBehaviorResult} onSummaryClose={() => setViewingBehaviorResult(null)} />
      )}
    </div>
  );
}

// ==========================================
// FORM COMPONENTS
// ==========================================
function ProjectReportDashboard({ users, st5Data, behaviorData, profile }) {
  
  const [selectedAffiliation, setSelectedAffiliation] = useState(profile.role === 'superadmin' ? 'all' : profile.affiliation);
  const [selectedModel, setSelectedModel] = useState('all');
  const [selectedDistrict, setSelectedDistrict] = useState('all');
  const [expandedRows, setExpandedRows] = useState({});
  
  const baseStudents = users.filter(u => (['student', 'community'].includes(u.accountType) || u.role === 'user') && (profile.role === 'superadmin' || u.affiliation === profile.affiliation));
  
  const allAffiliations = Array.from(new Set(baseStudents.map(u => u.affiliation).filter(Boolean))) as string[];
  
  // Filter affiliations based on model, district, and specific affiliation selection
  const filteredAffiliations = useMemo(() => {
    return allAffiliations.filter((aff: string) => {
      const meta = getAreaMetadata(aff);
      if (selectedModel !== 'all' && meta.model !== selectedModel) return false;
      if (selectedDistrict !== 'all' && meta.district !== selectedDistrict) return false;
      if (selectedAffiliation !== 'all' && aff !== selectedAffiliation) return false;
      return true;
    });
  }, [allAffiliations, selectedModel, selectedDistrict, selectedAffiliation]);
  
  const getStats = (affil) => {
    let studentsInAffil = baseStudents;
    if (affil === 'all') {
      // If 'all', calculate across filtered affiliations if filters are active
      studentsInAffil = baseStudents.filter(u => filteredAffiliations.includes(u.affiliation));
    } else {
      studentsInAffil = studentsInAffil.filter(u => u.affiliation === affil);
    }
    
    // ST-5 Data Processing
    const st5UserVisits: Record<string, any[]> = {};
    const st5InAffil = st5Data.filter(d => studentsInAffil.some(u => u.id === (d.uid || d.userId)));
    st5InAffil.forEach(d => {
      const id = d.uid || d.userId;
      if (!st5UserVisits[id]) st5UserVisits[id] = [];
      st5UserVisits[id].push(d);
    });

    const st5UniqueScreenedCount = Object.keys(st5UserVisits).length;
    const st5TotalVisitsCount = st5InAffil.length;
    const st5VisitsBreakdown = {};
    Object.values(st5UserVisits).forEach(visits => {
        const count = visits.length;
        for (let i = 1; i <= count; i++) {
            if (!st5VisitsBreakdown[i]) st5VisitsBreakdown[i] = 0;
            st5VisitsBreakdown[i]++;
        }
    });
    const st5RepeatScreenedStudents = studentsInAffil
        .filter(u => (st5UserVisits[u.id]?.length || 0) > 1)
        .map(u => ({
            ...u,
            times: st5UserVisits[u.id].length,
            visits: st5UserVisits[u.id].sort((a,b) => new Date(a.timestamp).getTime() - new Date(b.timestamp).getTime())
        }))
        .sort((a, b) => b.times - a.times);

    // Behavior Data Processing
    const behaviorUserVisits: Record<string, any[]> = {};
    const behaviorInAffil = behaviorData.filter(d => studentsInAffil.some(u => u.id === (d.uid || d.userId)));
    behaviorInAffil.forEach(d => {
      const id = d.uid || d.userId;
      if (!behaviorUserVisits[id]) behaviorUserVisits[id] = [];
      behaviorUserVisits[id].push(d);
    });

    const behaviorUniqueScreenedCount = Object.keys(behaviorUserVisits).length;
    const behaviorTotalVisitsCount = behaviorInAffil.length;
    const behaviorVisitsBreakdown = {};
    Object.values(behaviorUserVisits).forEach(visits => {
        const count = visits.length;
        for (let i = 1; i <= count; i++) {
            if (!behaviorVisitsBreakdown[i]) behaviorVisitsBreakdown[i] = 0;
            behaviorVisitsBreakdown[i]++;
        }
    });
    const behaviorRepeatScreenedStudents = studentsInAffil
        .filter(u => (behaviorUserVisits[u.id]?.length || 0) > 1)
        .map(u => ({
            ...u,
            times: behaviorUserVisits[u.id].length,
            visits: behaviorUserVisits[u.id].sort((a,b) => new Date(a.timestamp).getTime() - new Date(b.timestamp).getTime())
        }))
        .sort((a, b) => b.times - a.times);
        
    // Calculate overall unique screened across both ST-5 and Behavior
    const overallUniqueUsers = new Set([...Object.keys(st5UserVisits), ...Object.keys(behaviorUserVisits)]);
    const overallUniqueScreenedCount = overallUniqueUsers.size;

    const target = affil === 'all' ? 50 * (filteredAffiliations.length || 1) : 50;
    const progressPercent = target > 0 ? ((overallUniqueScreenedCount / target) * 100).toFixed(1) : '0';
    
    return {
        uniqueScreenedCount: overallUniqueScreenedCount,
        totalVisitsCount: st5TotalVisitsCount + behaviorTotalVisitsCount,
        target,
        progressPercent,
        visitsBreakdown: st5VisitsBreakdown,
        repeatScreenedStudents: st5RepeatScreenedStudents,
        
        st5: {
            uniqueCount: st5UniqueScreenedCount,
            totalCount: st5TotalVisitsCount,
            breakdown: st5VisitsBreakdown,
            repeatStudents: st5RepeatScreenedStudents
        },
        behavior: {
            uniqueCount: behaviorUniqueScreenedCount,
            totalCount: behaviorTotalVisitsCount,
            breakdown: behaviorVisitsBreakdown,
            repeatStudents: behaviorRepeatScreenedStudents
        }
    };
  };

  const overviewStats = getStats(selectedAffiliation);

  const toggleRow = (affil) => {
      setExpandedRows(prev => ({ ...prev, [affil]: !prev[affil] }));
  };

  
  const [isPrinting, setIsPrinting] = useState(false);

  const handlePrint = async () => {
    setIsPrinting(true);
    setTimeout(async () => {
        const element = document.getElementById('pdf-print-container');
        if (!element) {
            setIsPrinting(false);
            return;
        }
        try {
            const dataUrl = await toPng(element, { 
                quality: 0.95, 
                pixelRatio: 2, 
                backgroundColor: '#f8fafc',
                filter: (node) => {
                    if (node.classList && node.classList.contains('no-print')) {
                        return false;
                    }
                    return true;
                }
            });
            const pdf = new jsPDF({ orientation: 'landscape', unit: 'mm', format: 'a4' });
            const imgProps = pdf.getImageProperties(dataUrl);
            const pdfWidth = pdf.internal.pageSize.getWidth();
            const pdfHeight = (imgProps.height * pdfWidth) / imgProps.width;
            
            let position = 0;
            let heightLeft = pdfHeight;
            const pageHeight = pdf.internal.pageSize.getHeight();
            
            pdf.addImage(dataUrl, 'PNG', 0, position, pdfWidth, pdfHeight);
            heightLeft -= pageHeight;
            
            while (heightLeft > 0) {
                position = heightLeft - pdfHeight;
                pdf.addPage();
                pdf.addImage(dataUrl, 'PNG', 0, position, pdfWidth, pdfHeight);
                heightLeft -= pageHeight;
            }
            
            pdf.save(`project_report_${new Date().getTime()}.pdf`);
        } catch (err) {
            console.error('Error generating PDF', err);
        } finally {
            setIsPrinting(false);
        }
    }, 100);
  };

  return (
    <div id="report-dashboard-container" className="space-y-6 print-container animate-in fade-in duration-500 bg-slate-50/50 min-h-screen p-2 md:p-4 rounded-3xl">
      
      <div className="bg-white p-6 md:p-8 rounded-[2rem] shadow-sm border border-slate-100 flex flex-col md:flex-row justify-between items-start md:items-center gap-6">
        <div className="flex gap-4 items-start">
           <div className="text-blue-600 mt-1">
             <Trophy size={32} strokeWidth={2} />
           </div>
           <div>
             <h2 className="text-xl md:text-2xl font-black text-slate-800">สรุปผลและการติดตามโครงการ</h2>
             <p className="text-xs md:text-sm text-slate-500 font-medium mt-1">ติดตามความก้าวหน้าการคัดกรองแยกตามโมเดลและพื้นที่เป้าหมาย</p>
           </div>
        </div>

        <div className="flex flex-col md:flex-row items-stretch md:items-center gap-3 w-full md:w-auto flex-wrap">
          <div className="no-print">
            <PrivacyToggleButton className="w-full md:w-auto py-2.5" />
          </div>
          <button onClick={handlePrint} disabled={isPrinting} className={`bg-slate-50 hover:bg-slate-100 text-slate-700 border border-slate-200 px-4 py-2.5 rounded-xl font-bold flex items-center justify-center gap-2 transition shadow-sm text-sm no-print ${isPrinting ? 'opacity-50 cursor-not-allowed' : ''}`}>
            {isPrinting ? <RefreshCw size={16} className="animate-spin" /> : <Printer size={16} />} 
            {isPrinting ? 'กำลังเตรียม PDF...' : 'พิมพ์รายงาน'}
          </button>
          
          <div className="flex gap-3 w-full md:w-auto">
              <div className="bg-slate-50 px-5 py-3 rounded-2xl flex items-center gap-4 border border-slate-100 w-1/2 md:w-auto justify-between md:justify-start">
                  <div>
                      <div className="flex items-center gap-1.5 text-slate-500 text-[11px] font-bold mb-1">
                          <Users size={14} /> ยอดคัดกรอง
                      </div>
                      <div className="flex items-baseline gap-1">
                          <span className="text-2xl font-black text-slate-800">{overviewStats.uniqueScreenedCount}</span>
                          <span className="text-[10px] font-bold text-slate-500">คน</span>
                      </div>
                  </div>
                  <div className="text-[10px] text-slate-400 font-medium text-right mt-auto hidden md:block whitespace-nowrap">
                      ทั้งหมด {overviewStats.totalVisitsCount} ครั้ง (visits)
                  </div>
              </div>

              <div className="bg-emerald-50/50 px-5 py-3 rounded-2xl flex flex-col justify-center border border-emerald-100/50 w-1/2 md:w-auto">
                  <div className="flex items-center gap-1.5 text-slate-500 text-[11px] font-bold mb-1">
                      <Target size={14} /> เป้าหมายรวม
                  </div>
                  <div className="flex items-baseline gap-1">
                      <span className="text-2xl font-black text-slate-800">{overviewStats.target}</span>
                      <span className="text-[10px] font-bold text-slate-500">คน</span>
                  </div>
                  <div className="text-[11px] text-emerald-600 font-black mt-0.5">
                      คิดเป็น {overviewStats.progressPercent}%
                  </div>
              </div>
          </div>
        </div>
      </div>

      <div className="bg-white p-4 rounded-[1.5rem] shadow-sm border border-slate-100 flex flex-col md:flex-row md:items-center gap-4 no-print">
         <div className="flex items-center gap-2 text-slate-500 font-bold text-sm px-2">
            <Filter size={16} /> ตัวกรอง:
         </div>
         <div className="flex flex-wrap gap-3">
             {profile.role === 'superadmin' ? (
                 <select 
                    value={selectedAffiliation}
                    onChange={(e) => setSelectedAffiliation(e.target.value)}
                    className="bg-slate-50 border border-slate-200 text-slate-700 text-sm rounded-xl px-4 py-2 font-medium min-w-[200px] outline-none focus:border-blue-300 transition-colors"
                 >
                    <option value="all">ทุกพื้นที่เป้าหมาย / สังกัด</option>
                    {allAffiliations.map(aff => (
                        <option key={aff} value={aff}>{aff}</option>
                    ))}
                 </select>
             ) : (
                 <div className="bg-slate-50 border border-slate-200 text-slate-700 text-sm rounded-xl px-4 py-2 font-medium min-w-[200px] flex items-center">
                    {profile.affiliation}
                 </div>
             )}
             <select 
                value={selectedModel}
                onChange={(e) => setSelectedModel(e.target.value)}
                className="bg-slate-50 border border-slate-200 text-slate-700 text-sm rounded-xl px-4 py-2 font-medium min-w-[150px] outline-none focus:border-blue-300 transition-colors cursor-pointer"
             >
                <option value="all">ทุกโมเดล (ทั้งหมด)</option>
                {modelOptions.map(m => (
                    <option key={m} value={m}>{m}</option>
                ))}
             </select>
             <select 
                value={selectedDistrict}
                onChange={(e) => setSelectedDistrict(e.target.value)}
                className="bg-slate-50 border border-slate-200 text-slate-700 text-sm rounded-xl px-4 py-2 font-medium min-w-[150px] outline-none focus:border-blue-300 transition-colors cursor-pointer"
             >
                <option value="all">ทุกอำเภอ (ทั้งหมด)</option>
                {districtOptions.map(d => (
                    <option key={d} value={d}>{d}</option>
                ))}
             </select>
             {(selectedAffiliation !== 'all' || selectedModel !== 'all' || selectedDistrict !== 'all') && (
                <button
                    onClick={() => {
                        setSelectedAffiliation(profile.role === 'superadmin' ? 'all' : profile.affiliation);
                        setSelectedModel('all');
                        setSelectedDistrict('all');
                    }}
                    className="text-xs text-rose-500 hover:text-rose-700 font-bold px-3 py-2 rounded-xl bg-rose-50 hover:bg-rose-100 transition flex items-center gap-1"
                >
                    <X size={14} /> ล้างตัวกรอง
                </button>
             )}
         </div>
      </div>

      <div className="bg-white rounded-[2rem] shadow-sm border border-slate-100 overflow-hidden print-card">
          <div className="overflow-x-auto">
              <table className="w-full text-left">
                  <thead className="bg-slate-50/80 border-b border-slate-100 hidden md:table-header-group">
                      <tr>
                          <th className="p-5 font-bold text-slate-500 text-[11px] tracking-wider w-1/4">พื้นที่เป้าหมาย (AREA)</th>
                          <th className="p-5 font-bold text-slate-500 text-[11px] tracking-wider">โมเดล / อำเภอ</th>
                          <th className="p-5 font-bold text-slate-500 text-[11px] tracking-wider text-center">ยอดคัดกรอง (คน)</th>
                          <th className="p-5 font-bold text-slate-500 text-[11px] tracking-wider text-center">จำนวนครั้ง (VISITS)</th>
                          <th className="p-5 font-bold text-slate-500 text-[11px] tracking-wider text-center">เป้าหมาย (คน)</th>
                          <th className="p-5 font-bold text-slate-500 text-[11px] tracking-wider w-1/4">ความก้าวหน้า</th>
                      </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-50">
                      {filteredAffiliations.map(affil => {
                          const stats = getStats(affil);
                          const isExpanded = expandedRows[affil];
                          const meta = getAreaMetadata(affil);
                          
                          return (
                              <React.Fragment key={affil}>
                                  <tr className="hover:bg-slate-50/30 transition-colors group flex flex-col md:table-row">
                                      <td className="p-4 md:p-5">
                                          <button onClick={() => toggleRow(affil)} className="flex items-center gap-2 text-sm font-black text-slate-800 w-full text-left">
                                              <span className="no-print">
                                                  {isExpanded ? <ChevronDown size={16} className="text-slate-400" /> : <ChevronRight size={16} className="text-slate-400" />}
                                              </span>
                                              {affil} 
                                              <span className="no-print text-[9px] text-blue-500 font-medium bg-blue-50 px-2 py-0.5 rounded-full opacity-0 group-hover:opacity-100 transition-opacity ml-2 hidden md:inline-block">(คลิกดูรายละเอียด)</span>
                                          </button>
                                      </td>
                                      <td className="p-4 md:p-5 md:table-cell flex justify-between items-center bg-slate-50/50 md:bg-transparent">
                                          <span className="md:hidden text-[10px] font-bold text-slate-500">โมเดล / อำเภอ</span>
                                          <div className="flex flex-col items-start gap-1">
                                              <span className="text-[9px] font-black bg-indigo-50 text-indigo-600 px-2 py-0.5 rounded-full">{meta.model}</span>
                                              <span className="text-xs text-slate-600 font-medium pl-1">อ.{meta.district}</span>
                                          </div>
                                      </td>
                                      <td className="p-4 md:p-5 md:text-center md:table-cell flex justify-between items-center">
                                          <span className="md:hidden text-[10px] font-bold text-slate-500">ยอดคัดกรอง</span>
                                          <span className="text-lg font-black text-slate-800">{stats.uniqueScreenedCount}</span>
                                      </td>
                                      <td className="p-4 md:p-5 md:text-center md:table-cell flex justify-between items-center bg-slate-50/50 md:bg-transparent">
                                          <span className="md:hidden text-[10px] font-bold text-slate-500">จำนวนครั้ง (VISITS)</span>
                                          <span className="text-sm font-bold bg-slate-100 text-slate-600 px-3 py-1 rounded-full">{stats.totalVisitsCount}</span>
                                      </td>
                                      <td className="p-4 md:p-5 md:text-center flex justify-between md:justify-center items-center h-auto md:h-[72px] md:table-cell">
                                          <span className="md:hidden text-[10px] font-bold text-slate-500">เป้าหมาย</span>
                                          <div className="flex items-center gap-1 justify-end md:justify-center">
                                              <span className="text-lg font-black text-indigo-700">{stats.target}</span>
                                          </div>
                                      </td>
                                      <td className="p-4 md:p-5 md:table-cell flex flex-col justify-center bg-slate-50/50 md:bg-transparent">
                                          <div className="flex flex-col gap-1 w-full">
                                              <div className="flex justify-between items-end mb-1">
                                                  <span className="text-sm font-black text-teal-600">{stats.progressPercent}%</span>
                                                  <span className="text-[10px] text-slate-500 font-bold">{stats.uniqueScreenedCount} / {stats.target}</span>
                                              </div>
                                              <div className="w-full bg-slate-200 h-2 rounded-full overflow-hidden">
                                                  <div className="bg-teal-500 h-full rounded-full transition-all duration-1000" style={{ width: `${Math.min(100, Number(stats.progressPercent))}%` }}></div>
                                              </div>
                                          </div>
                                      </td>
                                  </tr>
                                  
                                  {(isExpanded || isPrinting) && (
                                      <tr className="bg-slate-50/30 print-row-expanded border-t border-slate-100">
                                          <td colSpan={6} className="p-4 md:p-8 border-b border-slate-100">
                                              
                                              <div className="mb-8">
                                                  <h5 className="flex items-center gap-2 text-[13px] font-black text-slate-700 mb-4">
                                                      <Activity size={16} className="text-blue-500" /> สรุปผลงานตามรายการครั้งที่ (Visits Breakdown)
                                                  </h5>
                                                  <div className="bg-white rounded-xl border border-slate-200 overflow-hidden shadow-sm">
                                                      <table className="w-full text-left text-sm">
                                                          <thead className="bg-slate-50 border-b border-slate-100">
                                                              <tr>
                                                                  <th className="p-3 font-bold text-slate-500 text-[11px] uppercase tracking-wider text-center">ครั้งที่</th>
                                                                  <th className="p-3 font-bold text-slate-500 text-[11px] uppercase tracking-wider text-center">เป้าหมาย (คน)</th>
                                                                  <th className="p-3 font-bold text-slate-500 text-[11px] uppercase tracking-wider text-center">ผลงานรวม (คน)</th>
                                                                  <th className="p-3 font-bold text-slate-500 text-[11px] uppercase tracking-wider text-center">ร้อยละ</th>
                                                              </tr>
                                                          </thead>
                                                          <tbody className="divide-y divide-slate-100">
                                                              {Object.keys(stats.visitsBreakdown).sort((a,b)=>Number(a)-Number(b)).map(visitNum => {
                                                                  const count = stats.visitsBreakdown[visitNum];
                                                                  const pct = stats.target > 0 ? ((count / stats.target) * 100).toFixed(1) : '0';
                                                                  return (
                                                                      <tr key={visitNum} className="hover:bg-slate-50/50">
                                                                          <td className="p-3 font-bold text-slate-700 text-center">{visitNum}</td>
                                                                          <td className="p-3 text-center text-slate-600 font-medium">{stats.target}</td>
                                                                          <td className="p-3 text-center">
                                                                              <span className="font-black text-blue-600">{count}</span>
                                                                          </td>
                                                                          <td className="p-3 text-center text-teal-600 font-bold">{pct}%</td>
                                                                      </tr>
                                                                  )
                                                              })}
                                                              {Object.keys(stats.visitsBreakdown).length === 0 && (
                                                                  <tr>
                                                                      <td colSpan={4} className="p-4 text-center text-slate-400 italic text-xs">ไม่มีข้อมูลการคัดกรอง</td>
                                                                  </tr>
                                                              )}
                                                          </tbody>
                                                      </table>
                                                  </div>
                                              </div>

                                              <div>
                                                  <h5 className="flex items-center gap-2 text-[13px] font-black text-slate-700 mb-4">
                                                      <Users size={16} className="text-orange-500" /> รายการซ้ำ / รับบริการหลายครั้ง - ประเมินสุขภาพจิต (ST-5) ({stats.st5.repeatStudents.length} รายการ)
                                                  </h5>
                                                  {stats.st5.repeatStudents.length > 0 ? (
                                                      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden shadow-sm mb-6">
                                                          <table className="w-full text-left text-sm">
                                                              <thead className="bg-slate-50 border-b border-slate-100">
                                                                  <tr>
                                                                      <th className="p-3 font-bold text-slate-500 text-[11px] uppercase tracking-wider">ชื่อ-สกุล</th>
                                                                      <th className="p-3 font-bold text-slate-500 text-[11px] uppercase tracking-wider text-center w-24 md:w-32">จำนวนครั้ง</th>
                                                                      <th className="p-3 font-bold text-slate-500 text-[11px] uppercase tracking-wider hidden md:table-cell">รายการครั้งที่ (Visits)</th>
                                                                  </tr>
                                                              </thead>
                                                              <tbody className="divide-y divide-slate-50">
                                                                  {stats.st5.repeatStudents.map((student, idx) => (
                                                                      <tr key={`st5-rep-${student.id}-${idx}`} className="hover:bg-slate-50/50">
                                                                          <td className="p-3 font-bold text-slate-700 text-xs">{student.name}</td>
                                                                          <td className="p-3 text-center">
                                                                              <span className="font-black text-orange-600 text-[13px]">{student.times}</span>
                                                                          </td>
                                                                          <td className="p-3 hidden md:table-cell">
                                                                              <div className="flex flex-wrap gap-1">
                                                                                  {student.visits.map((v, idx) => (
                                                                                      <span key={idx} className="bg-slate-100 text-slate-600 px-2 py-0.5 rounded text-[9px] font-medium border border-slate-200">
                                                                                          ครั้งที่ {idx + 1} ({new Date(v.timestamp).toLocaleDateString('th-TH', { day: '2-digit', month: '2-digit', year: '2-digit' })})
                                                                                      </span>
                                                                                  ))}
                                                                              </div>
                                                                          </td>
                                                                      </tr>
                                                                  ))}
                                                              </tbody>
                                                          </table>
                                                      </div>
                                                  ) : (
                                                      <div className="text-[13px] text-slate-400 italic bg-white p-4 rounded-xl border border-slate-200 shadow-sm mb-6">ไม่พบผู้รับบริการหลายครั้ง ST-5</div>
                                                  )}
                                                  
                                                  <h5 className="flex items-center gap-2 text-[13px] font-black text-slate-700 mb-4 mt-6">
                                                      <Users size={16} className="text-rose-500" /> รายการซ้ำ / รับบริการหลายครั้ง - ประเมินพฤติกรรม ({stats.behavior.repeatStudents.length} รายการ)
                                                  </h5>
                                                  {stats.behavior.repeatStudents.length > 0 ? (
                                                      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden shadow-sm">
                                                          <table className="w-full text-left text-sm">
                                                              <thead className="bg-slate-50 border-b border-slate-100">
                                                                  <tr>
                                                                      <th className="p-3 font-bold text-slate-500 text-[11px] uppercase tracking-wider">ชื่อ-สกุล</th>
                                                                      <th className="p-3 font-bold text-slate-500 text-[11px] uppercase tracking-wider text-center w-24 md:w-32">จำนวนครั้ง</th>
                                                                      <th className="p-3 font-bold text-slate-500 text-[11px] uppercase tracking-wider hidden md:table-cell">รายการครั้งที่ (Visits)</th>
                                                                  </tr>
                                                              </thead>
                                                              <tbody className="divide-y divide-slate-50">
                                                                  {stats.behavior.repeatStudents.map((student, idx) => (
                                                                      <tr key={`beh-rep-${student.id}-${idx}`} className="hover:bg-slate-50/50">
                                                                          <td className="p-3 font-bold text-slate-700 text-xs">{student.name}</td>
                                                                          <td className="p-3 text-center">
                                                                              <span className="font-black text-rose-600 text-[13px]">{student.times}</span>
                                                                          </td>
                                                                          <td className="p-3 hidden md:table-cell">
                                                                              <div className="flex flex-wrap gap-1">
                                                                                  {student.visits.map((v, idx) => (
                                                                                      <span key={idx} className="bg-slate-100 text-slate-600 px-2 py-0.5 rounded text-[9px] font-medium border border-slate-200">
                                                                                          ครั้งที่ {idx + 1} ({new Date(v.timestamp).toLocaleDateString('th-TH', { day: '2-digit', month: '2-digit', year: '2-digit' })})
                                                                                      </span>
                                                                                  ))}
                                                                              </div>
                                                                          </td>
                                                                      </tr>
                                                                  ))}
                                                              </tbody>
                                                          </table>
                                                      </div>
                                                  ) : (
                                                      <div className="text-[13px] text-slate-400 italic bg-white p-4 rounded-xl border border-slate-200 shadow-sm">ไม่พบผู้รับบริการหลายครั้ง พฤติกรรม</div>
                                                  )}
                                              </div>

                                          </td>
                                      </tr>
                                  )}
                              </React.Fragment>
                          )
                      })}
                      {filteredAffiliations.length === 0 && (
                          <tr>
                              <td colSpan={6} className="p-8 text-center text-slate-400 font-medium">ไม่พบข้อมูลพื้นที่เป้าหมายตามตัวกรองที่เลือก</td>
                          </tr>
                      )}
                  </tbody>
              </table>
          </div>
      </div>

      {/* Hidden Printable Container for PDF */}
      <div className="absolute top-[-9999px] left-[-9999px]">
        <div id="pdf-print-container" className="bg-white p-12 w-[1122px]" style={{ fontFamily: "Kanit, sans-serif" }}>
            <h1 className="text-xl font-bold text-center mb-6 text-black">สรุปผลและการติดตามความก้าวหน้าโครงการ Mental Care คัดกรองจิต & ประเมินพฤติกรรม</h1>
            
            <table className="w-full border-collapse border border-black text-sm text-black mb-4">
                <thead>
                    <tr>
                        <th rowSpan={2} className="border border-black p-2 text-center bg-gray-50 align-middle">พื้นที่เป้าหมาย (AREA)</th>
                        <th rowSpan={2} className="border border-black p-2 text-center bg-gray-50 align-middle">โมเดล / อำเภอ</th>
                        <th rowSpan={2} className="border border-black p-2 text-center bg-gray-50 align-middle">เป้าหมาย(คน)</th>
                        <th colSpan={Math.max(...filteredAffiliations.map(a => Math.max(...Object.keys(getStats(a).visitsBreakdown).map(Number), 0)), 1) * 2} className="border border-black p-2 text-center bg-gray-50">
                            จำนวนที่ได้รับการคัดกรอง(คน)
                        </th>
                    </tr>
                    <tr>
                        {Array.from({ length: Math.max(...filteredAffiliations.map(a => Math.max(...Object.keys(getStats(a).visitsBreakdown).map(Number), 0)), 1) }).map((_, i) => (
                            <React.Fragment key={i}>
                                <th className="border border-black p-2 text-center bg-gray-50">ครั้งที่ {i + 1}</th>
                                <th className="border border-black p-2 text-center bg-gray-50">ร้อยละ</th>
                            </React.Fragment>
                        ))}
                    </tr>
                </thead>
                <tbody>
                    {filteredAffiliations.map(affil => {
                        const stats = getStats(affil);
                        const meta = getAreaMetadata(affil);
                        const maxVisitsOverall = Math.max(...filteredAffiliations.map(a => Math.max(...Object.keys(getStats(a).visitsBreakdown).map(Number), 0)), 1);
                        return (
                            <tr key={affil}>
                                <td className="border border-black p-2">{affil}</td>
                                <td className="border border-black p-2 text-center">{meta.model} (อ.{meta.district})</td>
                                <td className="border border-black p-2 text-center">{stats.target}</td>
                                {Array.from({ length: maxVisitsOverall }).map((_, i) => {
                                    const visitNum = i + 1;
                                    const count = stats.visitsBreakdown[visitNum] || 0;
                                    const percent = stats.target > 0 ? ((count / stats.target) * 100).toFixed(1) : '0.0';
                                    return (
                                        <React.Fragment key={`${affil}-${visitNum}`}>
                                            <td className="border border-black p-2 text-center">{count > 0 ? count : ''}</td>
                                            <td className="border border-black p-2 text-center">{count > 0 ? percent : ''}</td>
                                        </React.Fragment>
                                    );
                                })}
                            </tr>
                        );
                    })}
                </tbody>
            </table>
            
            <div className="mt-4 text-left text-sm italic text-slate-800 font-bold">
                หมายเหตุ ครั้งที่ เพิ่มตามจำนวน ที่พบการคัดกรอง
            </div>
            <div className="mt-1 text-right text-sm italic text-slate-800 font-bold">
                ภายใต้กิจกรรม MiniFlagShip Saun
            </div>
        </div>
      </div>

    </div>
  );
}

const timestampToDateInputValue = (ts: any): string => {
  const num = Number(ts);
  const d = !isNaN(num) && num > 0 ? new Date(num) : (ts ? new Date(ts) : new Date());
  const validDate = isNaN(d.getTime()) ? new Date() : d;
  const yyyy = validDate.getFullYear();
  const mm = String(validDate.getMonth() + 1).padStart(2, '0');
  const dd = String(validDate.getDate()).padStart(2, '0');
  return `${yyyy}-${mm}-${dd}`;
};

const dateInputValueToTimestamp = (dateStr: string, originalTs?: any): number => {
  if (!dateStr) return originalTs ? Number(originalTs) || Date.now() : Date.now();
  const [y, m, d] = dateStr.split('-').map(Number);
  if (!y || !m || !d) return Date.now();
  const origNum = Number(originalTs);
  const base = !isNaN(origNum) && origNum > 0 ? new Date(origNum) : new Date();
  const result = new Date(
    y,
    m - 1,
    d,
    isNaN(base.getTime()) ? 12 : base.getHours(),
    isNaN(base.getTime()) ? 0 : base.getMinutes(),
    isNaN(base.getTime()) ? 0 : base.getSeconds()
  );
  return isNaN(result.getTime()) ? Date.now() : result.getTime();
};

function ST5Form({ onSubmit, onCancel, initialData, studentName }: { onSubmit: (answers: number[], totalScore: number, updatedTimestamp?: number) => any; onCancel: () => void; initialData?: any; studentName?: string }) {
  const [isSubmitting, setIsSubmitting] = useState(false);

  // แปลงข้อมูลคำตอบเดิมอย่างปลอดภัย รองรับทั้ง Array ตัวเลข/ตัวอักษร, q1-q5, หรือกรณีมีเฉพาะคะแนนรวม (score)
  const parseInitialAnswers = (data: any): (number | null)[] => {
    if (!data) return Array(5).fill(null);
    if (Array.isArray(data.answers) && data.answers.length === 5) {
      const parsed = data.answers.map((v: any) => {
        const n = Number(v);
        return !isNaN(n) && n >= 0 && n <= 3 ? n : null;
      });
      if (parsed.every((v: any) => v !== null)) return parsed;
    }
    if (data.q1 !== undefined && data.q2 !== undefined && data.q3 !== undefined && data.q4 !== undefined && data.q5 !== undefined) {
      return [Number(data.q1) || 0, Number(data.q2) || 0, Number(data.q3) || 0, Number(data.q4) || 0, Number(data.q5) || 0];
    }
    if (data.score !== undefined && data.score !== null && !isNaN(Number(data.score))) {
      let rem = Math.min(15, Math.max(0, Math.round(Number(data.score))));
      const dist: number[] = [0, 0, 0, 0, 0];
      let idx = 0;
      while (rem > 0) {
        if (dist[idx % 5] < 3) {
          dist[idx % 5]++;
          rem--;
        }
        idx++;
        if (idx > 30) break;
      }
      return dist;
    }
    return Array(5).fill(null);
  };

  const [answers, setAnswers] = useState<(number | null)[]>(() => parseInitialAnswers(initialData));
  const [assessmentDate, setAssessmentDate] = useState<string>(() => timestampToDateInputValue(initialData?.timestamp));

  useEffect(() => {
    setAnswers(parseInitialAnswers(initialData));
    setAssessmentDate(timestampToDateInputValue(initialData?.timestamp));
  }, [initialData]);

  const isComplete = answers.every(a => a !== null && !isNaN(Number(a)));
  const totalScore = answers.reduce<number>((a, b) => a + (Number(b) || 0), 0);
  const currentStatus = calculateST5(totalScore);
  const previewTimestamp = dateInputValueToTimestamp(assessmentDate, initialData?.timestamp);
  const thaiDatePreview = new Date(previewTimestamp).toLocaleDateString('th-TH', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  });

  return (
    <div className="bg-white p-6 md:p-10 rounded-[2.5rem] shadow-2xl border border-slate-100 max-w-3xl mx-auto animate-in fade-in zoom-in-95 duration-300 relative max-h-[88vh] overflow-y-auto custom-scrollbar">
      <button
        type="button"
        onClick={onCancel}
        className="absolute top-5 right-5 w-10 h-10 rounded-full bg-slate-100 hover:bg-rose-50 text-slate-500 hover:text-rose-500 flex items-center justify-center transition cursor-pointer"
        title="ปิดหน้าต่าง"
      >
        <X size={20} />
      </button>

      <div className="text-center mb-6">
        <div className="inline-flex items-center gap-2 px-3.5 py-1 rounded-full bg-sky-50 text-sky-700 border border-sky-200 text-xs font-bold mb-2">
          <HeartPulse size={14} />
          {initialData ? 'โหมดแก้ไขผลการประเมิน ST-5' : 'ประเมินความเครียด (ST-5)'}
          {studentName ? ` • ${studentName}` : ''}
        </div>
        <h3 className="text-xl md:text-2xl font-black mb-2 text-slate-800">
          {initialData ? 'แก้ไขแบบประเมินความเครียด (ST-5)' : 'แบบประเมินความเครียด (ST-5)'}
        </h3>
        <span className="bg-pink-100 text-pink-600 px-4 py-1.5 rounded-full text-xs md:text-sm font-medium border border-pink-200 inline-block">
          ในช่วง 2-4 สัปดาห์ที่ผ่านมา ท่านมีอาการเหล่านี้บ่อยแค่ไหน?
        </span>
      </div>

      {/* แถบเลือก/แก้ไขวันที่ประเมิน และสรุปคะแนนรวมแบบเรียลไทม์ */}
      <div className="mb-6 grid grid-cols-1 md:grid-cols-2 gap-3">
        <div className="p-4 rounded-2xl bg-sky-50/70 border border-sky-200 flex flex-col justify-center gap-1.5">
          <div className="flex items-center justify-between">
            <label className="text-xs font-extrabold text-sky-800 flex items-center gap-1.5">
              <Calendar size={14} className="text-sky-600" />
              วันที่ทำการประเมิน
            </label>
            <span className="text-[11px] font-bold text-sky-700 bg-white px-2.5 py-0.5 rounded-full border border-sky-200">
              พ.ศ.: {thaiDatePreview}
            </span>
          </div>
          <input
            type="date"
            value={assessmentDate}
            onChange={(e) => setAssessmentDate(e.target.value)}
            className="w-full px-3.5 py-2 rounded-xl border border-sky-200 bg-white text-slate-700 font-bold text-sm focus:outline-none focus:ring-2 focus:ring-sky-400 cursor-pointer"
          />
        </div>

        <div className="p-4 rounded-2xl bg-slate-50 border border-slate-200 flex flex-col justify-center gap-2">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-bold text-slate-600">คะแนนรวมจากการเลือก:</span>
            <span className="text-lg md:text-xl font-black text-slate-800">{totalScore} <span className="text-xs font-normal text-slate-400">/ 15 คะแนน</span></span>
          </div>
          <div className="flex items-center justify-end">
            {isComplete ? (
              <span className={`px-3.5 py-1 rounded-full text-xs font-bold border shadow-2xs ${currentStatus.color}`}>
                ระดับผลประเมิน: {currentStatus.level}
              </span>
            ) : (
              <span className="text-xs font-bold text-amber-600 bg-amber-50 px-3 py-1 rounded-full border border-amber-200">
                กรุณาเลือกคำตอบให้ครบทั้ง 5 ข้อ
              </span>
            )}
          </div>
        </div>
      </div>
      
      <div className="space-y-4">
        {st5Questions.map((q, idx) => (
          <div key={idx} className="bg-slate-50 p-4 md:p-5 rounded-3xl border border-slate-100 transition hover:border-sky-200">
            <p className="font-bold text-slate-700 mb-3 text-sm md:text-base">{idx + 1}. {q}</p>
            <div className="grid grid-cols-2 md:grid-cols-4 gap-2 md:gap-3">
              {st5Options.map(opt => (
                <button
                  type="button"
                  key={opt.value}
                  onClick={() => { const n = [...answers]; n[idx] = opt.value; setAnswers(n); }}
                  className={`p-3 text-xs md:text-sm rounded-2xl font-bold transition-all duration-200 cursor-pointer ${
                    Number(answers[idx]) === opt.value && answers[idx] !== null
                      ? 'bg-sky-500 text-white shadow-md transform scale-[1.02]' 
                      : 'bg-white text-slate-500 border border-slate-200 hover:border-sky-300 hover:bg-sky-50'
                  }`}
                >
                  <div>{opt.label}</div>
                  <div className={`text-[10px] mt-0.5 ${Number(answers[idx]) === opt.value && answers[idx] !== null ? 'text-sky-100' : 'text-slate-400'}`}>
                    ({opt.value} คะแนน)
                  </div>
                </button>
              ))}
            </div>
          </div>
        ))}
      </div>

      <div className="mt-8 flex flex-col-reverse md:flex-row gap-3 pt-6 border-t border-slate-100">
        <button type="button" onClick={onCancel} className="flex-1 py-3.5 bg-slate-100 rounded-2xl text-slate-600 hover:bg-slate-200 font-bold transition cursor-pointer">
          ยกเลิก
        </button>
        <button
          type="button"
          onClick={async () => {
            setIsSubmitting(true);
            try {
              const numericAnswers = answers.map(a => Number(a) || 0);
              const updatedTs = dateInputValueToTimestamp(assessmentDate, initialData?.timestamp);
              await onSubmit(numericAnswers, totalScore, updatedTs);
            } finally {
              setIsSubmitting(false);
            }
          }}
          disabled={!isComplete || isSubmitting}
          className="flex-[2] py-3.5 bg-gradient-to-r from-sky-500 to-indigo-500 text-white rounded-2xl font-bold hover:opacity-95 disabled:opacity-40 disabled:from-slate-300 disabled:to-slate-300 shadow-lg shadow-sky-200 transition text-base md:text-lg cursor-pointer"
        >
          {isSubmitting ? 'กำลังบันทึกข้อมูล...' : initialData ? 'บันทึกการแก้ไขผล ST-5 🌟' : 'บันทึกผลการประเมิน 🌟'}
        </button>
      </div>
    </div>
  );
}

function BehaviorForm({ targetUser, onDone, initialData, st5History = [], behaviorHistory = [], triggerAlert }) {
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [selections, setSelections] = useState(() => {
    if (initialData && initialData.selections) {
      return {
        desirable: initialData.selections.desirable || [],
        undesirable: initialData.selections.undesirable || []
      };
    }
    return { desirable: [], undesirable: [] };
  });
  const [st5RoundId, setSt5RoundId] = useState(
    initialData?.st5RoundId || ''
  );
  const [assessmentDate, setAssessmentDate] = useState<string>(() =>
    timestampToDateInputValue(initialData?.timestamp)
  );

  useEffect(() => {
    if (initialData) {
      setSelections({
        desirable: initialData.selections?.desirable || [],
        undesirable: initialData.selections?.undesirable || [],
      });
      setSt5RoundId(initialData.st5RoundId || '');
      setAssessmentDate(timestampToDateInputValue(initialData.timestamp));
    }
  }, [initialData]);

  const toggleSelection = (type, item) => {
    setSelections(prev => {
      const current = prev[type];
      return current.includes(item) 
        ? { ...prev, [type]: current.filter(i => i !== item) }
        : { ...prev, [type]: [...current, item] };
    });
  };

  const handleSave = async () => {
    setIsSubmitting(true);
    try {
      const timestamp = dateInputValueToTimestamp(assessmentDate, initialData?.timestamp);
      const payload = { 
        targetUid: targetUser.id, 
        targetName: targetUser.rawName || targetUser.name, 
        selections: selections || { desirable: [], undesirable: [] },
        desirable: (selections?.desirable || []).join(', '),
        undesirable: (selections?.undesirable || []).join(', '),
        timestamp, 
        st5RoundId 
      };
      
      if (initialData && initialData.id) {
        // โหมดแก้ไข (อัปเดตทั้งพฤติกรรม รอบอ้างอิง และวันที่ประเมิน)
        await updateDoc(doc(db, 'artifacts', appId, 'public', 'data', 'behaviors', String(initialData.id)), {
          selections,
          desirable: payload.desirable,
          undesirable: payload.undesirable,
          st5RoundId,
          timestamp,
        });
        syncToGoogleSheet('EDIT_BEHAVIOR', { ...payload, oldTimestamp: initialData.timestamp });
      } else {
        // โหมดสร้างใหม่
        await addDoc(collection(db, 'artifacts', appId, 'public', 'data', 'behaviors'), payload);
        syncToGoogleSheet('BEHAVIOR', payload);
      }
      
      onDone();
    } finally {
      setIsSubmitting(false);
    }
  };

  const renderSection = (type, categories, colorTheme) => (
    <div className={`p-6 rounded-[2rem] border-2 mb-6 ${colorTheme.bg} ${colorTheme.border}`}>
      <h3 className={`text-lg font-black mb-6 flex items-center gap-2 ${colorTheme.text}`}>
        {type === 'desirable' ? <CheckCircle2 className="fill-teal-100"/> : <AlertCircle className="fill-rose-100"/>} 
        {type === 'desirable' ? 'พฤติกรรมที่น่าชื่นชม' : 'พฤติกรรมที่ต้องเฝ้าระวัง'}
      </h3>
      <div className="space-y-4">
        {categories.map((cat, cIdx) => (
          <div key={cIdx} className="bg-white/80 p-5 rounded-3xl shadow-sm">
            <p className="font-bold text-slate-700 mb-3 text-sm">{cat.cat}</p>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-2">
              {cat.items.map((item, iIdx) => {
                const isChecked = selections[type].includes(item);
                return (
                  <label key={iIdx} className={`flex items-start p-3 rounded-2xl border-2 cursor-pointer transition-all ${isChecked ? colorTheme.activeItem : 'bg-white border-transparent hover:bg-slate-50'}`}>
                    <input type="checkbox" className={`mt-0.5 w-5 h-5 rounded border-slate-300 focus:ring-0 cursor-pointer ${colorTheme.checkbox}`} checked={isChecked} onChange={() => toggleSelection(type, item)} />
                    <span className={`ml-3 text-sm leading-tight ${isChecked ? 'font-bold text-slate-800' : 'text-slate-600 font-medium'}`}>{item}</span>
                  </label>
                )
              })}
            </div>
          </div>
        ))}
      </div>
    </div>
  );

  const behPreviewTs = dateInputValueToTimestamp(assessmentDate, initialData?.timestamp);
  const behThaiDatePreview = new Date(behPreviewTs).toLocaleDateString('th-TH', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  });

  return (
    <div className="bg-white p-6 md:p-8 rounded-[2.5rem] shadow-xl shadow-slate-200/40 border border-slate-100 mt-2 animate-in fade-in slide-in-from-top-4 duration-300 max-h-[85vh] overflow-y-auto custom-scrollbar">
      <div className="mb-8">
        <h3 className="text-2xl font-black text-slate-800">
          {initialData ? '✏️ แก้ไขแบบประเมินพฤติกรรม' : 'แบบประเมินพฤติกรรม'}
        </h3>
        <p className="text-slate-500 text-sm mt-1 mb-4">เลือกติ๊กพฤติกรรมที่สังเกตเห็นในตัวนักเรียน</p>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <div className="bg-sky-50/70 p-4 rounded-2xl border border-sky-200 flex flex-col gap-2">
            <div className="flex items-center justify-between">
              <label className="text-sm font-bold text-sky-900 flex items-center gap-1.5">
                <Calendar size={15} className="text-sky-600" />
                วันที่ประเมินพฤติกรรม
              </label>
              <span className="text-xs font-bold text-sky-700 bg-white px-2.5 py-0.5 rounded-full border border-sky-200">
                พ.ศ.: {behThaiDatePreview}
              </span>
            </div>
            <input
              type="date"
              value={assessmentDate}
              onChange={(e) => setAssessmentDate(e.target.value)}
              className="w-full p-2.5 rounded-xl border border-sky-200 bg-white text-slate-700 font-bold text-sm focus:outline-none focus:ring-2 focus:ring-sky-400 cursor-pointer"
            />
          </div>

          {st5History && st5History.length > 0 && (
            <div className="bg-slate-50 p-4 rounded-2xl border border-slate-100 flex flex-col gap-2">
               <label className="text-sm font-bold text-slate-700">อ้างอิงจากการประเมินสุขภาพจิต (ST-5)</label>
               <select 
                 className="w-full p-2.5 rounded-xl border border-slate-200 text-sm focus:outline-none focus:ring-2 focus:ring-purple-400 focus:border-transparent bg-white text-slate-700 font-medium"
                 value={st5RoundId}
                 onChange={(e) => {
                   const selectedId = e.target.value;
                   if (selectedId) {
                     const alreadyAssessed = behaviorHistory.find(b => b.st5RoundId === selectedId && (!initialData || b.id !== initialData.id));
                     if (alreadyAssessed) {
                       if (triggerAlert) {
                         triggerAlert('มีการประเมินพฤติกรรมแล้วในครั้งนี้ หากต้องการแก้ไขกรุณากดปุ่ม "แก้ไข" ในรายการด้านล่าง', 'error');
                       }
                       return;
                     }
                   }
                   setSt5RoundId(selectedId);
                 }}
               >
                  <option value="">ไม่ระบุ / ประเมินทั่วไป</option>
                  {st5History.map((st5, idx) => {
                    const roundNum = st5History.length - idx;
                    const dateStr = new Date(st5.timestamp).toLocaleDateString('th-TH', { dateStyle: 'short' });
                    return (
                      <option key={`${st5.id}-${idx}`} value={st5.id}>
                        ครั้งที่ {roundNum} ({dateStr}) - {st5.level || calculateST5(st5.score).level}
                      </option>
                    );
                  })}
               </select>
            </div>
          )}
        </div>
      </div>
      {renderSection('desirable', behaviors.desirable, { bg: 'bg-teal-50/50', border: 'border-teal-100', text: 'text-teal-700', activeItem: 'bg-teal-50 border-teal-200 shadow-sm', checkbox: 'text-teal-500' })}
      {renderSection('undesirable', behaviors.undesirable, { bg: 'bg-rose-50/50', border: 'border-rose-100', text: 'text-rose-700', activeItem: 'bg-rose-50 border-rose-200 shadow-sm', checkbox: 'text-rose-500' })}
      
      <div className="flex flex-col-reverse md:flex-row gap-4 mt-8 pt-6">
        <button onClick={onDone} className="flex-1 py-4 bg-slate-100 rounded-2xl text-slate-500 font-bold hover:bg-slate-200 transition cursor-pointer">ยกเลิก</button>
        <button onClick={handleSave} disabled={isSubmitting} className="flex-[2] py-4 bg-slate-800 text-white rounded-2xl font-bold hover:bg-slate-700 disabled:opacity-50 shadow-lg transition cursor-pointer">
          {initialData ? 'บันทึกการแก้ไข' : 'บันทึกพฤติกรรม'}
        </button>
      </div>
    </div>
  );
}
// ==========================================
// EXECUTIVE SUMMARY REPORT - FOR SUPERADMIN
// ==========================================
// ==========================================
// EXECUTIVE SUMMARY REPORT - FOR SUPERADMIN
// ==========================================
// ==========================================
// EXECUTIVE SUMMARY REPORT - FOR SUPERADMIN
// ==========================================
// ==========================================
// EXECUTIVE SUMMARY REPORT - FOR SUPERADMIN
// ==========================================
function ExecutiveSummaryReport({ users, st5Data, behaviorData, profile }) {
  const [reportTab, setReportTab] = useState('kpi');
  const [selectedSt5Round, setSelectedSt5Round] = useState<string>('latest'); // 'latest', '1', '2', '3', ...
  const [isExporting, setIsExporting] = useState(false);
  const printRef = useRef(null);

  const getSafeTsExec = (t: any): number => {
    if (!t) return 0;
    if (typeof t === 'number') return t;
    if (t?.toMillis && typeof t.toMillis === 'function') return t.toMillis();
    if (t?.seconds) return t.seconds * 1000;
    const d = new Date(t).getTime();
    return isNaN(d) ? 0 : d;
  };

  // --- Data Processing ---
  const students = users.filter(u => ['student', 'community'].includes(u.accountType) || u.role === 'user');
  const studentIds = new Set(students.map(u => u.id));
  
  // Link evaluations to students
  const st5Linked = st5Data.filter(d => studentIds.has(d.uid) || studentIds.has(d.userId));
  const behaviorLinked = behaviorData.filter(d => studentIds.has(d.targetUid));
  
  // ยอดคัดกรอง (Unique Screened Users)
  const uniqueScreenedUsers = new Set([
    ...st5Linked.map(d => d.uid || d.userId),
    ...behaviorLinked.map(d => d.targetUid)
  ]);
  const totalScreenedStudents = uniqueScreenedUsers.size;

  const totalEvaluations = st5Linked.length + behaviorLinked.length;
  
  const st5Risk = st5Linked.filter(d => ['เครียดสูง', 'เครียดรุนแรง'].includes(d.level) || parseInt(d.score) >= 8);
  const uniqueRiskUsers = new Set(st5Risk.map(d => d.uid || d.userId));
  
  const riskPercentage = totalScreenedStudents > 0 ? ((uniqueRiskUsers.size / totalScreenedStudents) * 100).toFixed(1) : '0';

  const affiliations = [...new Set(students.map(u => u.affiliation).filter(Boolean))];

  // Table Data & Sorting
  const tableData = affiliations.map(aff => {
    const affStudents = students.filter(s => s.affiliation === aff);
    const affStudentIds = new Set(affStudents.map(s => s.id));
    
    const affSt5 = st5Linked.filter(d => affStudentIds.has(d.uid) || affStudentIds.has(d.userId));
    const affBehaviors = behaviorLinked.filter(d => affStudentIds.has(d.targetUid));
    
    // Unique screened in this affiliation
    const affUniqueScreened = new Set([
      ...affSt5.map(d => d.uid || d.userId),
      ...affBehaviors.map(d => d.targetUid)
    ]).size;
    
    const affRisk = affSt5.filter(d => ['เครียดสูง', 'เครียดรุนแรง'].includes(d.level) || parseInt(d.score) >= 8);
    const affUniqueRisk = new Set(affRisk.map(d => d.uid || d.userId)).size;
    
    let goodBehCount = 0;
    let badBehCount = 0;
    affBehaviors.forEach(beh => {
      if (beh.selections && beh.selections.desirable && beh.selections.desirable.length > 0) goodBehCount++;
      if (beh.selections && beh.selections.undesirable && beh.selections.undesirable.length > 0) badBehCount++;
    });
    
    return { 
      name: aff, 
      students: affUniqueScreened, 
      evaluations: affSt5.length + affBehaviors.length, 
      risk: affUniqueRisk,
      goodBeh: goodBehCount,
      badBeh: badBehCount
    };
  }).sort((a, b) => b.students - a.students);

  // ST-5 Chart Data แยกตามครั้งที่ประเมิน (เรียงเวลาเก่า -> ใหม่: index 0 = ครั้งที่ 1)
  const studentSt5ChronoMap: Record<string, any[]> = {};
  let execMaxRound = 0;
  students.forEach(user => {
    const uSt5 = st5Linked
      .filter(s => String(s.uid) === String(user.id) || String(s.userId) === String(user.id))
      .sort((a, b) => getSafeTsExec(a.timestamp) - getSafeTsExec(b.timestamp));
    studentSt5ChronoMap[user.id] = uSt5;
    if (uSt5.length > execMaxRound) execMaxRound = uSt5.length;
  });

  const execRoundOptions = [
    {
      value: 'latest',
      label: `ครั้งล่าสุดของแต่ละคน (${Object.values(studentSt5ChronoMap).filter(a => a.length > 0).length} คน)`
    },
    ...Array.from({ length: execMaxRound }, (_, idx) => {
      const r = idx + 1;
      const cnt = Object.values(studentSt5ChronoMap).filter(a => a.length >= r).length;
      return {
        value: String(r),
        label: `ประเมิน ST-5 ครั้งที่ ${r}${r === 1 ? ' (แรกเริ่ม)' : ''} (${cnt} คน)`
      };
    })
  ];

  const execSelectedRoundLabel =
    selectedSt5Round === 'latest'
      ? 'ผลการประเมินครั้งล่าสุดของแต่ละบุคคล'
      : `ผลการประเมิน ST-5 ครั้งที่ ${selectedSt5Round}`;

  let riskCounts = {
    'Low': 0,
    'Medium': 0,
    'High': 0,
    'Severe': 0
  };
  let validSt5Count = 0;

  students.forEach(user => {
    const uSt5 = studentSt5ChronoMap[user.id] || [];
    const targetRecord =
      selectedSt5Round === 'latest'
        ? (uSt5.length > 0 ? uSt5[uSt5.length - 1] : null)
        : (uSt5[Number(selectedSt5Round) - 1] || null);

    if (targetRecord) {
      const targetScore = Number(targetRecord.score) || 0;
      const risk = calculateST5(targetScore).risk;
      if (riskCounts[risk] !== undefined) {
        riskCounts[risk]++;
        validSt5Count++;
      }
    }
  });

  const st5PieData = [
    { name: 'เครียดน้อย (ปกติ)', value: riskCounts['Low'], fill: '#10b981' },
    { name: 'เครียดปานกลาง', value: riskCounts['Medium'], fill: '#facc15' },
    { name: 'เครียดสูง', value: riskCounts['High'], fill: '#f97316' },
    { name: 'เครียดรุนแรง', value: riskCounts['Severe'], fill: '#ef4444' }
  ].filter(d => d.value > 0);
  
  const maxSt5Level = st5PieData.length > 0 ? st5PieData.reduce((max, current) => current.value > (max?.value || 0) ? current : max, st5PieData[0]) : null;
  const st5PieInterpretation = validSt5Count === 0 
    ? `การแปรผล: ยังไม่มีข้อมูลการประเมิน ST-5 (${execSelectedRoundLabel})`
    : `การแปรผล (${execSelectedRoundLabel}): เยาวชนส่วนใหญ่อยู่ในกลุ่ม "${maxSt5Level?.name || 'ไม่มีข้อมูล'}" จำนวน ${maxSt5Level?.value || 0} คน คิดเป็น ${Math.round(((maxSt5Level?.value || 0) / validSt5Count) * 100)}% จากผู้ประเมินทั้งหมด ${validSt5Count} คน`;

  const barData = tableData.slice(0, 5);
  const maxAffiliation = barData[0];
  const barInterpretation = maxAffiliation 
    ? `การแปรผล: องค์กร/สถานที่ที่มีเยาวชนเข้ารับการประเมินสูงสุดคือ "${maxAffiliation.name}" (จำนวน ${maxAffiliation.students} คน) ควรจัดสรรทรัพยากรพี่เลี้ยงให้เหมาะสมกับสัดส่วนนี้`
    : 'การแปรผล: ยังไม่มีข้อมูลจำนวนเยาวชนในระบบ';


  // AI Policy Recommendations
  const generateRecommendations = () => {
      let recs = [];
      if (parseFloat(riskPercentage) > 15) {
          recs.push({ title: "🚨 การแทรกแซงเร่งด่วน (Urgent Intervention)", text: "พบสัดส่วนเยาวชนกลุ่มเสี่ยงสูงมากกว่า 15% ควรเร่งประสานผู้เชี่ยวชาญเพื่อจัดกิจกรรมกลุ่มบำบัดด่วนในพื้นที่ที่มีกลุ่มเสี่ยงหนาแน่น" });
      } else {
          recs.push({ title: "🛡️ การรักษาระดับ (Maintenance)", text: "สัดส่วนความเครียดอยู่ในเกณฑ์ที่ควบคุมได้ ควรจัดกิจกรรมส่งเสริมสุขภาพจิตเชิงบวกอย่างต่อเนื่องเพื่อสร้างภูมิคุ้มกันทางใจให้เยาวชน" });
      }
      recs.push({ title: "📊 การติดตามผล (Monitoring)", text: "เน้นย้ำให้พี่เลี้ยงโครงการประเมิน ST-5 ซ้ำในกลุ่มเสี่ยงทุกๆ 2 สัปดาห์ เพื่อติดตามแนวโน้มและการตอบสนองต่อการช่วยเหลืออย่างใกล้ชิด" });
      return recs;
  };
  const recommendations = generateRecommendations();

  // --- ADD BEHAVIOR LOGIC ---
  const posBehaviorsList = [
    "การใฝ่เรียนรู้", "การคิดวิเคราะห์", "การแก้ปัญหา", 
    "การควบคุมอารมณ์", "ความเห็นอกเห็นใจผู้อื่น", "ความภาคภูมิใจในตนเอง", 
    "ความรับผิดชอบและวินัย", "จิตสาธารณะ", "การดูแลสุขภาพกาย"
  ];
  
  const negBehaviorsList = [
    "การใช้ความรุนแรงและรังแกกัน (Bullying)", 
    "การก่อความเดือดร้อนรำคาญ",
    "การใช้สารเสพติด", 
    "การพนัน", 
    "พฤติกรรมทางเพศที่ไม่ปลอดภัย",
    "ภาวะซึมเศร้าและวิตกกังวล",
    "อารมณ์ฉุนเฉียวและก้าวร้าว",
    "การหนีเรียน", 
    "พฤติกรรมถดถอยในการเรียน",
    "การหมกมุ่นกับสื่อออนไลน์"
  ];

  let badCategories = {};
  let goodCategories = {};
  behaviorLinked.forEach(beh => {
    if (beh.selections && beh.selections.undesirable) {
      beh.selections.undesirable.forEach(item => { badCategories[item] = (badCategories[item] || 0) + 1; });
    }
    if (beh.selections && beh.selections.desirable) {
      beh.selections.desirable.forEach(item => { goodCategories[item] = (goodCategories[item] || 0) + 1; });
    }
  });

  const radarData = posBehaviorsList.map(item => ({
    subject: item.replace('การ', '').replace('ความ', ''), 
    A: goodCategories[item] || 0,
    fullMark: totalScreenedStudents || 1
  }));
  const radarMaxPos = Math.max(...radarData.map(d => d.A));
  const radarDomainMax = radarMaxPos === 0 ? 1 : 'dataMax';

  const negativeChartData = negBehaviorsList.map(item => {
    let shortName = item;
    if (item === "การใช้ความรุนแรงและรังแกกัน (Bullying)") shortName = "Bullying";
    else if (item === "การก่อความเดือดร้อนรำคาญ") shortName = "เดือดร้อนรำคาญ";
    else if (item === "การใช้สารเสพติด") shortName = "สารเสพติด";
    else if (item === "การพนัน") shortName = "พนัน";
    else if (item === "พฤติกรรมทางเพศที่ไม่ปลอดภัย") shortName = "พฤติกรรมทางเพศ";
    else if (item === "ภาวะซึมเศร้าและวิตกกังวล") shortName = "ซึมเศร้า/วิตกกังวล";
    else if (item === "อารมณ์ฉุนเฉียวและก้าวร้าว") shortName = "ก้าวร้าว";
    else if (item === "การหนีเรียน") shortName = "หนีเรียน";
    else if (item === "พฤติกรรมถดถอยในการเรียน") shortName = "เรียนถดถอย";
    else if (item === "การหมกมุ่นกับสื่อออนไลน์") shortName = "ติดสื่อออนไลน์";
      
    return {
      name: shortName,
      count: badCategories[item] || 0
    };
  }).sort((a, b) => b.count - a.count);
  
  const maxPositive = radarData.reduce((max, current) => current.A > (max?.A || 0) ? current : max, radarData[0]);
  const positiveInterpretation = radarMaxPos === 0 
    ? 'การแปรผล: ปัจจุบันยังไม่พบข้อมูลพฤติกรรมเชิงบวก' 
    : `การแปรผล: จุดแข็งที่พบมากที่สุดคือ "${maxPositive?.subject || 'ไม่มีข้อมูล'}" ควรส่งเสริมเพื่อเป็นปัจจัยปกป้อง`;

  const maxNegative = negativeChartData[0];
  const negativeInterpretation = maxNegative?.count === 0 
    ? 'การแปรผล: ปัจจุบันยังไม่พบข้อมูลพฤติกรรมเสี่ยง' 
    : `การแปรผล: พฤติกรรมเสี่ยงที่พบมากที่สุดคือ "${maxNegative?.name || 'ไม่มีข้อมูล'}" (${maxNegative?.count} ครั้ง) ควรเฝ้าระวังอย่างใกล้ชิด`;

  // --- DEMOGRAPHIC ANALYSIS ---
  const demographicAnalysis = () => {
    const validUsers = students.filter(u => u.gender || u.age);
    if (validUsers.length === 0) return { hasData: false, insights: ["ยังไม่มีข้อมูลเพศและอายุในระบบ (ผู้ดูแลระบบสามารถเข้าไปแก้ไขข้อมูลผู้ใช้เพื่อเพิ่ม เพศ และ อายุ ได้)"] };
    
    // Process Gender Data
    const byGender = { 'ชาย': { count: 0, st5Sum: 0, st5Count: 0, badBeh: 0, goodBeh: 0, st5Items: [0,0,0,0,0] }, 'หญิง': { count: 0, st5Sum: 0, st5Count: 0, badBeh: 0, goodBeh: 0, st5Items: [0,0,0,0,0] }, 'อื่นๆ': { count: 0, st5Sum: 0, st5Count: 0, badBeh: 0, goodBeh: 0, st5Items: [0,0,0,0,0] } };
    let ageGroups = { 'ต่ำกว่า 15': { count: 0, st5Sum: 0, st5Count: 0, badBeh: 0, goodBeh: 0, st5Items: [0,0,0,0,0] }, '15-18': { count: 0, st5Sum: 0, st5Count: 0, badBeh: 0, goodBeh: 0, st5Items: [0,0,0,0,0] }, '19 ขึ้นไป': { count: 0, st5Sum: 0, st5Count: 0, badBeh: 0, goodBeh: 0, st5Items: [0,0,0,0,0] } };

    validUsers.forEach(u => {
       const uId = u.id;
       const uSt5 = st5Linked.filter(d => d.uid === uId || d.userId === uId);
       const uBeh = behaviorLinked.filter(d => d.targetUid === uId);
       
       let uSt5Score = 0;
       let uSt5Answers = [0,0,0,0,0];
       if (uSt5.length > 0) {
           uSt5Score = uSt5.reduce((sum, val) => sum + parseInt(val.score || 0), 0) / uSt5.length;
           // Find latest ST-5 for detailed item analysis
           const latest = [...uSt5].sort((a, b) => b.timestamp - a.timestamp)[0];
           if (latest.answers && latest.answers.length === 5) {
               uSt5Answers = latest.answers;
           }
       }

       let uBad = 0, uGood = 0;
       uBeh.forEach(b => {
           if (b.selections?.undesirable) uBad += b.selections.undesirable.length;
           if (b.selections?.desirable) uGood += b.selections.desirable.length;
       });

       if (u.gender && byGender[u.gender]) {
           byGender[u.gender].count++;
           if (uSt5.length > 0) { 
               byGender[u.gender].st5Sum += uSt5Score; 
               byGender[u.gender].st5Count++; 
               for(let i=0;i<5;i++) byGender[u.gender].st5Items[i] += uSt5Answers[i];
           }
           byGender[u.gender].badBeh += uBad;
           byGender[u.gender].goodBeh += uGood;
       }

       if (u.age) {
           const age = parseInt(u.age);
           let group = '';
           if (age < 15) group = 'ต่ำกว่า 15';
           else if (age <= 18) group = '15-18';
           else group = '19 ขึ้นไป';
           
           ageGroups[group].count++;
           if (uSt5.length > 0) { 
               ageGroups[group].st5Sum += uSt5Score; 
               ageGroups[group].st5Count++; 
               for(let i=0;i<5;i++) ageGroups[group].st5Items[i] += uSt5Answers[i];
           }
           ageGroups[group].badBeh += uBad;
           ageGroups[group].goodBeh += uGood;
       }
    });

    let insights = [];
    const st5Questions = [
      "มีปัญหาการนอน", "สมาธิน้อยลง", "หงุดหงิด/ว้าวุ่นใจ", "รู้สึกเบื่อ เซ็ง", "ไม่อยากพบปะผู้คน"
    ];
    
    // Gender Insights
    if (byGender['ชาย'].count > 0 && byGender['หญิง'].count > 0) {
        const maleAvgSt5 = byGender['ชาย'].st5Count ? (byGender['ชาย'].st5Sum / byGender['ชาย'].st5Count).toFixed(1) : 0;
        const femaleAvgSt5 = byGender['หญิง'].st5Count ? (byGender['หญิง'].st5Sum / byGender['หญิง'].st5Count).toFixed(1) : 0;
        insights.push(`เพศสัมพันธ์กับความเครียด: เพศหญิงมีคะแนนความเครียดรวมเฉลี่ย (${femaleAvgSt5}) เทียบกับเพศชาย (${maleAvgSt5})`);

        const maleAvgBad = byGender['ชาย'].count ? (byGender['ชาย'].badBeh / byGender['ชาย'].count).toFixed(1) : 0;
        const femaleAvgBad = byGender['หญิง'].count ? (byGender['หญิง'].badBeh / byGender['หญิง'].count).toFixed(1) : 0;
        insights.push(`เพศสัมพันธ์กับพฤติกรรม: เพศชายพบพฤติกรรมเสี่ยงเฉลี่ย (${maleAvgBad} พฤติกรรม/คน) เทียบกับเพศหญิง (${femaleAvgBad} พฤติกรรม/คน)`);
        
        // Detailed ST-5 by gender
        let highestMaleItem = 0, highestMaleItemScore = 0;
        let highestFemaleItem = 0, highestFemaleItemScore = 0;
        for(let i=0;i<5;i++) {
            const mScore = byGender['ชาย'].st5Count ? byGender['ชาย'].st5Items[i]/byGender['ชาย'].st5Count : 0;
            const fScore = byGender['หญิง'].st5Count ? byGender['หญิง'].st5Items[i]/byGender['หญิง'].st5Count : 0;
            if(mScore > highestMaleItemScore) { highestMaleItemScore = mScore; highestMaleItem = i; }
            if(fScore > highestFemaleItemScore) { highestFemaleItemScore = fScore; highestFemaleItem = i; }
        }
        if (byGender['ชาย'].st5Count > 0) insights.push(`ปัญหาสุขภาพจิตรายข้อ (ชาย): พบปัญหา "${st5Questions[highestMaleItem]}" สูงที่สุด`);
        if (byGender['หญิง'].st5Count > 0) insights.push(`ปัญหาสุขภาพจิตรายข้อ (หญิง): พบปัญหา "${st5Questions[highestFemaleItem]}" สูงที่สุด`);
    }

    // Age Insights
    let maxStressAge = '';
    let maxStressVal = 0;
    let maxStressAgeItem = 0;
    let maxStressAgeItemVal = 0;
    Object.keys(ageGroups).forEach(k => {
        if (ageGroups[k].st5Count > 0) {
           const avg = ageGroups[k].st5Sum / ageGroups[k].st5Count;
           if (avg > maxStressVal) { 
               maxStressVal = avg; 
               maxStressAge = k;
               // Find worst item for this age group
               for(let i=0;i<5;i++) {
                   const itemAvg = ageGroups[k].st5Items[i]/ageGroups[k].st5Count;
                   if (itemAvg > maxStressAgeItemVal) { maxStressAgeItemVal = itemAvg; maxStressAgeItem = i; }
               }
           }
        }
    });
    if (maxStressAge && maxStressVal > 0) {
        insights.push(`อายุสัมพันธ์กับความเครียด: ช่วงอายุ "${maxStressAge}" มีความเครียดสูงสุดเฉลี่ย (${maxStressVal.toFixed(1)} คะแนน) โดยมีปัญหาหลักรายข้อคือ "${st5Questions[maxStressAgeItem]}"`);
    }

    return { hasData: true, insights, summary: { gender: byGender, age: ageGroups } };
  };
  const demoData = demographicAnalysis();

  // --- AI INSIGHTS (Issue Specific) ---
  const generateAIInsights = () => {
    let insights = [];
    if (totalScreenedStudents < 5) return ["ข้อมูลยังไม่เพียงพอสำหรับการวิเคราะห์เชิงลึกด้วย AI (ต้องการข้อมูลอย่างน้อย 5 เคส)"];
    
    // Insight 1: Physical Health vs Gaming/Stress
    const lowHealthCount = radarData.find(d => d.subject === "ดูแลสุขภาพกาย")?.A || 0;
    const gamingCount = negativeChartData.find(d => d.name === "ติดสื่อออนไลน์")?.count || 0;
    if (lowHealthCount === 0 && gamingCount > 0) {
        insights.push(`พบความเชื่อมโยงน่าสนใจ: มีแนวโน้มที่เยาวชนขาดการดูแลสุขภาพกายจะสัมพันธ์กับพฤติกรรมติดสื่อออนไลน์ (${gamingCount} เคส)`);
    }

    // Insight 2: Self-esteem vs Bullying
    const esteemCount = radarData.find(d => d.subject === "ภาคภูมิใจในตนเอง")?.A || 0;
    const bullyingCount = negativeChartData.find(d => d.name === "Bullying")?.count || 0;
    if (esteemCount === 0 && bullyingCount > 0) {
        insights.push(`พฤติกรรมการรังแกกัน (Bullying) ${bullyingCount} เคส มักเกิดควบคู่กับการขาดความภาคภูมิใจในตนเอง`);
    }

    if (insights.length === 0) {
      insights.push("ระดับสุขภาพจิตและพฤติกรรมของประชากรกลุ่มนี้ยังอยู่ในเกณฑ์ที่ควบคุมได้ดี ไม่มีสัญญาณเตือนภัยเชิงพฤติกรรมร่วมที่น่ากังวลแบบก้าวกระโดด");
    }

    return insights;
  };
  const aiInsightTexts = generateAIInsights();


  // Export PDF Logic
  // Export PDF Logic
  // Export PDF Logic
  const handleExportPDF = async () => {
    if (!printRef.current) return;
    setIsExporting(true);
    try {
      const element = printRef.current;
      
      // Temporarily show the element to capture it (move it to viewable area)
      const originalPosition = element.style.position;
      const originalTop = element.style.top;
      const originalLeft = element.style.left;
      const originalZIndex = element.style.zIndex;
      const originalPointer = element.style.pointerEvents;
      
      // Bring to front but keep it mostly out of the way to avoid UI flicker if possible,
      // but it MUST be within the viewport or at least rendered.
      element.style.position = 'absolute';
      element.style.top = '0px';
      element.style.left = '0px';
      element.style.zIndex = '9999';
      element.style.pointerEvents = 'auto';
      
      // Wait for React to render and fonts to load
      await new Promise(resolve => setTimeout(resolve, 800));
      

      
      // Hide it again
      element.style.position = originalPosition;
      element.style.top = originalTop;
      element.style.left = originalLeft;
      element.style.zIndex = originalZIndex;
      element.style.pointerEvents = originalPointer;
      
      const pdf = new jsPDF('p', 'mm', 'a4');
      const pdfWidth = pdf.internal.pageSize.getWidth();
      const pageHeight = pdf.internal.pageSize.getHeight();

      const pages = Array.from(element.children);
      
      for (let i = 0; i < pages.length; i++) {
        const pageEl = pages[i] as HTMLElement;
        const pageCanvas = await toPng(pageEl, { 
          quality: 1.0, 
          backgroundColor: '#ffffff', 
          pixelRatio: 2, 
          width: 794 
        });
        
        const pageImgHeight = (pageEl.offsetHeight * pdfWidth) / 794;
        
        if (i > 0) pdf.addPage();
        
        // If content is longer than A4, scale it down to fit one page.
        // Otherwise, draw it at natural size.
        const finalHeight = pageImgHeight > pageHeight ? pageHeight : pageImgHeight;
        
        pdf.addImage(pageCanvas, 'PNG', 0, 0, pdfWidth, finalHeight);
      }
      
      pdf.save(`Executive_Report_${new Date().getTime()}.pdf`);
    } catch (err) {
      console.error(err);
      alert('เกิดข้อผิดพลาดในการสร้าง PDF');
    } finally {
      setIsExporting(false);
    }
  };

  const renderKPIs = (isPrint = false) => (
      <>
        <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
          <div className={`bg-blue-50 ${isPrint ? 'p-2' : 'p-4'} rounded-2xl border border-blue-100 text-center shadow-sm`}>
            <div className="text-blue-500 mb-1 flex justify-center"><Users size={isPrint ? 20 : 28} /></div>
            <div className={`${isPrint ? 'text-2xl' : 'text-3xl'} font-black text-blue-700`}>{totalScreenedStudents}</div>
            <div className={`${isPrint ? 'text-[10px]' : 'text-xs'} font-bold text-blue-600 mt-1`}>ยอดคัดกรอง (คน)</div>
          </div>
          <div className={`bg-emerald-50 ${isPrint ? 'p-2' : 'p-4'} rounded-2xl border border-emerald-100 text-center shadow-sm`}>
            <div className="text-emerald-500 mb-1 flex justify-center"><BarChart3 size={isPrint ? 20 : 28} /></div>
            <div className={`${isPrint ? 'text-2xl' : 'text-3xl'} font-black text-emerald-700`}>{totalEvaluations}</div>
            <div className={`${isPrint ? 'text-[10px]' : 'text-xs'} font-bold text-emerald-600 mt-1`}>การประเมินรวม (ครั้ง)</div>
          </div>
          <div className={`bg-rose-50 ${isPrint ? 'p-2' : 'p-4'} rounded-2xl border border-rose-100 text-center shadow-sm`}>
            <div className="text-rose-500 mb-1 flex justify-center"><AlertCircle size={isPrint ? 20 : 28} /></div>
            <div className={`${isPrint ? 'text-2xl' : 'text-3xl'} font-black text-rose-700`}>{uniqueRiskUsers.size}</div>
            <div className={`${isPrint ? 'text-[10px]' : 'text-xs'} font-bold text-rose-600 mt-1`}>พบกลุ่มเสี่ยง (คน)</div>
          </div>
          <div className={`bg-purple-50 ${isPrint ? 'p-2' : 'p-4'} rounded-2xl border border-purple-100 text-center shadow-sm`}>
            <div className="text-purple-500 mb-1 flex justify-center"><TrendingUp size={isPrint ? 20 : 28} /></div>
            <div className={`${isPrint ? 'text-2xl' : 'text-3xl'} font-black text-purple-700`}>{riskPercentage}%</div>
            <div className={`${isPrint ? 'text-[10px]' : 'text-xs'} font-bold text-purple-600 mt-1`}>สัดส่วนกลุ่มเสี่ยง</div>
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-6 pt-2">
          <div className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="text-base font-bold text-slate-700 flex items-center gap-2">
                <PieChart size={18} className="text-indigo-500" /> สัดส่วนระดับความเครียด
              </h3>
              {isPrint ? (
                <span className="text-[11px] font-bold text-indigo-700 bg-indigo-50 px-2.5 py-0.5 rounded-full border border-indigo-200">
                  {execSelectedRoundLabel} ({validSt5Count} คน)
                </span>
              ) : (
                <select
                  value={selectedSt5Round}
                  onChange={(e) => setSelectedSt5Round(e.target.value)}
                  aria-label="กรองครั้งที่ประเมิน ST-5"
                  className="bg-indigo-50 border border-indigo-200 text-indigo-700 text-xs font-bold rounded-xl px-3 py-1.5 outline-none focus:ring-2 focus:ring-indigo-400 cursor-pointer"
                >
                  {execRoundOptions.map(opt => (
                    <option key={`exec-opt-${opt.value}`} value={opt.value}>{opt.label}</option>
                  ))}
                </select>
              )}
            </div>

            {/* การ์ดสรุปจำนวนแต่ละสี (เขียว/เหลือง/ส้ม/แดง) ชัดเจนสำหรับรายงาน */}
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
              {[
                { label: 'สีเขียว', sub: 'เครียดน้อย', count: riskCounts.Low, box: 'bg-emerald-50 border-emerald-200', num: 'text-emerald-700', dot: 'bg-emerald-500' },
                { label: 'สีเหลือง', sub: 'ปานกลาง', count: riskCounts.Medium, box: 'bg-amber-50 border-amber-200', num: 'text-amber-700', dot: 'bg-yellow-400' },
                { label: 'สีส้ม', sub: 'เครียดสูง', count: riskCounts.High, box: 'bg-orange-50 border-orange-200', num: 'text-orange-700', dot: 'bg-orange-500' },
                { label: 'สีแดง', sub: 'รุนแรง', count: riskCounts.Severe, box: 'bg-rose-50 border-rose-200', num: 'text-rose-700', dot: 'bg-red-500' }
              ].map((c, idx) => {
                const pct = validSt5Count > 0 ? ((c.count / validSt5Count) * 100).toFixed(1) : '0.0';
                return (
                  <div key={`exec-c-${idx}`} className={`${isPrint ? 'p-1.5' : 'p-2.5'} rounded-xl border ${c.box}`}>
                    <div className="flex items-center justify-between">
                      <span className="text-[10px] font-black text-slate-700 flex items-center gap-1">
                        <span className={`w-2 h-2 rounded-full ${c.dot}`} /> {c.label}
                      </span>
                      <span className="text-[9px] font-bold text-slate-500">{pct}%</span>
                    </div>
                    <div className="mt-1 flex items-baseline gap-1">
                      <span className={`${isPrint ? 'text-base' : 'text-xl'} font-black leading-none ${c.num}`}>{c.count}</span>
                      <span className="text-[10px] font-bold text-slate-500">คน</span>
                    </div>
                    <div className="text-[9px] text-slate-500 font-medium">{c.sub}</div>
                  </div>
                );
              })}
            </div>

            <div className="h-64 bg-slate-50/50 rounded-2xl p-2 border border-slate-100 flex items-center justify-center">
              {isPrint ? (
                <RechartsPieChart width={300} height={250}>
                  <Pie data={st5PieData} cx={150} cy={120} innerRadius={45} outerRadius={70} paddingAngle={2} dataKey="value" label={({name, value, percent}) => `${name} ${value} คน (${(percent * 100).toFixed(0)}%)`} labelLine={false} style={{fontSize: '10px', fontWeight: 'bold'}} isAnimationActive={false}>
                    {st5PieData.map((entry, index) => (
                      <Cell key={`cell-${index}`} fill={entry.fill} />
                    ))}
                  </Pie>
                </RechartsPieChart>
              ) : (
                <ResponsiveContainer width="100%" height="100%">
                  <RechartsPieChart>
                    <Pie data={st5PieData} cx="50%" cy="50%" innerRadius={45} outerRadius={70} paddingAngle={2} dataKey="value" label={({name, value, percent}) => `${name} ${value} คน (${(percent * 100).toFixed(0)}%)`} labelLine={false} style={{fontSize: '11px', fontWeight: 'bold'}} isAnimationActive={false}>
                      {st5PieData.map((entry, index) => (
                        <Cell key={`cell-${index}`} fill={entry.fill} />
                      ))}
                    </Pie>
                    <Tooltip formatter={(val: any) => [`${val} คน`, 'จำนวนนักเรียน']} />
                  </RechartsPieChart>
                </ResponsiveContainer>
              )}
            </div>
            <p className="text-xs text-slate-500 text-center px-4">กราฟแสดงสัดส่วนระดับความเครียดของเยาวชน ({execSelectedRoundLabel} • รวม {validSt5Count} คน) โดยแบ่งตามเกณฑ์ของกรมสุขภาพจิต</p>
            <div className={`mt-4 p-4 bg-indigo-50/50 rounded-2xl border border-indigo-100 ${isPrint ? '!p-2 !mt-2' : ''}`}>
              <p className={`${isPrint ? 'text-xs' : 'text-sm'} font-medium text-indigo-800`}>{st5PieInterpretation}</p>
            </div>
          </div>

          <div className="space-y-4">
            <h3 className="text-base font-bold text-slate-700 flex items-center gap-2">
              <BarChart2 size={18} className="text-teal-500" /> 5 องค์กรที่มีเยาวชนสูงสุด
            </h3>
            <div className="h-64 bg-slate-50/50 rounded-2xl p-2 border border-slate-100 flex items-center justify-center">
              {isPrint ? (
                <BarChart width={300} height={250} data={barData} margin={{ top: 10, right: 10, left: -20, bottom: 25 }}>
                  <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#f1f5f9" />
                  <XAxis dataKey="name" tick={{fontSize: 10, fill: '#64748b'}} angle={-45} textAnchor="end" interval={0} />
                  <YAxis tick={{fontSize: 11, fill: '#64748b'}} />
                  <Bar dataKey="students" name="เยาวชน (คน)" fill="#3b82f6" radius={[4, 4, 0, 0]} isAnimationActive={false} />
                </BarChart>
              ) : (
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={barData} margin={{ top: 10, right: 10, left: -20, bottom: 25 }}>
                    <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#f1f5f9" />
                    <XAxis dataKey="name" tick={{fontSize: 10, fill: '#64748b'}} angle={-45} textAnchor="end" interval={0} />
                    <YAxis tick={{fontSize: 11, fill: '#64748b'}} />
                    <Tooltip cursor={{fill: '#f8fafc'}} />
                    <Bar dataKey="students" name="เยาวชน (คน)" fill="#3b82f6" radius={[4, 4, 0, 0]} isAnimationActive={false} />
                  </BarChart>
                </ResponsiveContainer>
              )}
            </div>
            <p className="text-xs text-slate-500 text-center px-4">กราฟแสดง 5 หน่วยงานที่มีจำนวนเยาวชนที่ได้รับการคัดกรองมากที่สุด เพื่อใช้วางแผนการลงพื้นที่</p>
            <div className={`mt-4 p-4 bg-teal-50/50 rounded-2xl border border-teal-100 ${isPrint ? '!p-2 !mt-2' : ''}`}>
              <p className={`${isPrint ? 'text-xs' : 'text-sm'} font-medium text-teal-800`}>{barInterpretation}</p>
            </div>
          </div>
        </div>
      </>
  );

  const renderBehavior = (isPrint = false) => (
      <div className="grid lg:grid-cols-2 gap-6 pt-2">
            {/* Radar Chart (Positive Behaviors) */}
            <div className="space-y-4">
              <h3 className="text-base font-bold text-slate-700 flex items-center gap-2">
                <CheckCircle2 size={18} className="text-teal-400"/> Positive Behavior Radar
              </h3>
              <div className="bg-slate-50/50 p-2 rounded-2xl border border-slate-100 flex flex-col items-center">
                <p className="text-[10px] text-slate-400 w-full mb-1 text-center">จุดแข็งและศักยภาพของเป้าหมาย (Protective Factors)</p>
                <div className="w-full h-64">
                  {isPrint ? (
                    <RadarChart cx={150} cy={120} outerRadius={70} width={300} height={250} data={radarData}>
                      <PolarGrid stroke="#e2e8f0" />
                      <PolarAngleAxis dataKey="subject" tick={{ fill: '#64748b', fontSize: 10, fontWeight: 'bold' }} />
                      <PolarRadiusAxis angle={30} domain={[0, radarDomainMax]} tick={false} axisLine={false}/>
                      <Radar name="ความถี่พฤติกรรมเชิงบวก" dataKey="A" stroke="#14b8a6" fill="#14b8a6" fillOpacity={radarMaxPos === 0 ? 0 : 0.4} strokeOpacity={radarMaxPos === 0 ? 0 : 1} isAnimationActive={false} />
                    </RadarChart>
                  ) : (
                    <ResponsiveContainer width="100%" height="100%">
                      <RadarChart cx="50%" cy="50%" outerRadius="70%" data={radarData}>
                        <PolarGrid stroke="#e2e8f0" />
                        <PolarAngleAxis dataKey="subject" tick={{ fill: '#64748b', fontSize: 10, fontWeight: 'bold' }} />
                        <PolarRadiusAxis angle={30} domain={[0, radarDomainMax]} tick={false} axisLine={false}/>
                        <Radar name="ความถี่พฤติกรรมเชิงบวก" dataKey="A" stroke="#14b8a6" fill="#14b8a6" fillOpacity={radarMaxPos === 0 ? 0 : 0.4} strokeOpacity={radarMaxPos === 0 ? 0 : 1} />
                        <Tooltip contentStyle={{borderRadius: '12px', border: 'none'}}/>
                      </RadarChart>
                    </ResponsiveContainer>
                  )}
                </div>
              </div>
              <div className={`mt-2 p-4 bg-teal-50/50 rounded-2xl border border-teal-100 ${isPrint ? '!p-2 !mt-1' : ''}`}>
                <p className={`${isPrint ? 'text-xs' : 'text-sm'} font-medium text-teal-800`}>{positiveInterpretation}</p>
              </div>
            </div>

            {/* Negative Behavior */}
            <div className="space-y-4">
               <h3 className="text-base font-bold text-slate-700 flex items-center gap-2">
                 <AlertCircle size={18} className="text-rose-400"/> Negative Behavior Distribution
               </h3>
               <div className="bg-slate-50/50 p-4 rounded-2xl border border-slate-100 flex flex-col justify-center h-[282px]">
                 <p className="text-[10px] text-slate-400 w-full mb-3 text-center">จัดอันดับความถี่ของพฤติกรรมเสี่ยงและปัญหา (Risk Factors)</p>
                 <div className="space-y-3 overflow-y-auto pr-2">
                    {negativeChartData.slice(0, 5).map((item, idx) => {
                      const maxCount = negativeChartData[0]?.count || 1;
                      const pct = (item.count / maxCount) * 100;
                      let barColor = "bg-rose-500";
                      if (idx > 0 && pct < 70) barColor = "bg-orange-400";
                      if (idx > 2 && pct < 40) barColor = "bg-amber-300";
                      if (item.count === 0) barColor = "bg-slate-200";

                      return (
                        <div key={idx} className="relative">
                          <div className="flex justify-between text-[11px] font-bold text-slate-700 mb-1 relative z-10 px-1">
                             <span>{idx + 1}. {item.name}</span>
                             <span>{item.count > 0 ? `${item.count} ครั้ง` : '-'}</span>
                          </div>
                          <div className="w-full bg-slate-100 h-5 rounded-md overflow-hidden relative">
                            <div className={`h-full ${barColor} ${isPrint ? '' : 'transition-all duration-1000'}`} style={{ width: `${item.count === 0 ? 0 : Math.max(pct, 5)}%` }}></div>
                          </div>
                        </div>
                      );
                    })}
                 </div>
               </div>
               <div className={`mt-2 p-4 bg-rose-50/50 rounded-2xl border border-rose-100 ${isPrint ? '!p-2 !mt-1' : ''}`}>
                 <p className={`${isPrint ? 'text-xs' : 'text-sm'} font-medium text-rose-800`}>{negativeInterpretation}</p>
               </div>
            </div>
      </div>
  );

  const renderTable = (isPrint = false) => {
        const sortedByRisk = [...tableData].sort((a, b) => b.risk - a.risk);
        const topRiskAffil = sortedByRisk[0];
        const tableInterpretation = topRiskAffil && topRiskAffil.risk > 0 
          ? `การแปรผล: องค์กร/สถานที่ที่มีเยาวชนกลุ่มเสี่ยงสูงสุดคือ "${topRiskAffil.name}" (จำนวน ${topRiskAffil.risk} คน) ควรจัดลำดับความสำคัญในการลงพื้นที่และจัดกิจกรรม Intervention ให้กับสถานที่นี้เป็นอันดับแรก`
          : 'การแปรผล: ปัจจุบันยังไม่พบเยาวชนกลุ่มเสี่ยงในระบบ';
          
        return (
        <div className="space-y-4">
          <h3 className="text-base font-bold text-slate-700 flex items-center gap-2">
            <Layers size={18} className="text-blue-500" /> ข้อมูลแยกตามสังกัด
          </h3>
          <p className="text-sm text-slate-500 mb-2">ตารางสรุปยอดการคัดกรองพฤติกรรมและความเครียดของเยาวชนในแต่ละสถานศึกษา/ชุมชน พร้อมสัดส่วนกลุ่มเสี่ยงที่ต้องเฝ้าระวัง</p>
          <div className={`${isPrint ? '' : 'overflow-x-auto'} rounded-xl border border-slate-200 shadow-sm`}>
            <table className={`w-full ${isPrint ? 'text-xs' : 'text-sm'} text-left`}>
              <thead className="bg-slate-50 text-slate-600 font-bold border-b border-slate-200">
                <tr>
                  <th className={`px-4 ${isPrint ? 'py-1.5' : 'py-3'}`}>หน่วยงาน/สถานศึกษา</th>
                  <th className={`px-4 ${isPrint ? 'py-1.5' : 'py-3'} text-center`}>เยาวชน</th>
                  <th className={`px-4 ${isPrint ? 'py-1.5' : 'py-3'} text-center`}>ประเมิน ST-5</th>
                  <th className={`px-4 ${isPrint ? 'py-1.5' : 'py-3'} text-center text-rose-600`}>พบกลุ่มเสี่ยง</th>
                  <th className={`px-4 ${isPrint ? 'py-1.5' : 'py-3'} text-center text-teal-600`}>ประเมินพฤติกรรมบวก</th>
                  <th className={`px-4 ${isPrint ? 'py-1.5' : 'py-3'} text-center text-orange-600`}>ประเมินพฤติกรรมลบ</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 bg-white">
                {tableData.map((row, idx) => (
                  <tr key={idx} className="hover:bg-slate-50/50 transition-colors">
                    <td className={`px-4 ${isPrint ? 'py-1.5' : 'py-3'} font-medium text-slate-800`}>{row.name}</td>
                    <td className={`px-4 ${isPrint ? 'py-1.5' : 'py-3'} text-center font-medium`}>{row.students}</td>
                    <td className={`px-4 ${isPrint ? 'py-1.5' : 'py-3'} text-center text-slate-500`}>{row.evaluations}</td>
                    <td className={`px-4 ${isPrint ? 'py-1.5' : 'py-3'} text-center font-bold text-rose-600`}>{row.risk}</td>
                    <td className={`px-4 ${isPrint ? 'py-1.5' : 'py-3'} text-center font-bold text-teal-600`}>{row.goodBeh}</td>
                    <td className={`px-4 ${isPrint ? 'py-1.5' : 'py-3'} text-center font-bold text-orange-600`}>{row.badBeh}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className={`mt-4 p-4 bg-orange-50/50 rounded-2xl border border-orange-100 ${isPrint ? '!p-2 !mt-2' : ''}`}>
            <p className={`${isPrint ? 'text-xs' : 'text-sm'} font-medium text-orange-800`}>{tableInterpretation}</p>
          </div>
        </div>
  );}

  return (
    <div className="space-y-6 max-w-5xl mx-auto">
      {/* Header & Export Button */}
      <div className="flex flex-col md:flex-row justify-between items-center bg-white p-5 md:p-6 rounded-2xl shadow-sm border border-slate-100 gap-4">
        <div className="text-center md:text-left">
          <h2 className="text-2xl font-black text-slate-800">รายงานสำหรับผู้บริหาร</h2>
          <p className="text-slate-500 text-sm mt-1">ข้อมูลเชิงลึกและบทสรุป (Executive Summary)</p>
        </div>
        <div className="flex flex-wrap items-center justify-center gap-3 w-full md:w-auto">
          <PrivacyToggleButton className="py-3.5 px-4" />
          <button onClick={handleExportPDF} disabled={isExporting} className="w-full sm:w-auto bg-slate-800 hover:bg-slate-700 text-white px-6 py-3.5 rounded-xl font-bold flex items-center justify-center gap-2 shadow-md transition-all">
            {isExporting ? <RefreshCw className="animate-spin" size={18} /> : <FileText size={18} />}
            {isExporting ? 'กำลังประมวลผล PDF...' : 'ส่งออก PDF ฉบับสมบูรณ์'}
          </button>
        </div>
      </div>

      {/* Interactive Tabs Menu */}
      <div className="flex overflow-x-auto bg-slate-50 p-1.5 rounded-3xl border border-slate-100 shadow-inner hide-on-print snap-x">
        <button onClick={() => setReportTab('kpi')} className={`flex-1 py-3 px-4 rounded-2xl flex items-center justify-center gap-2 text-sm font-bold transition-all whitespace-nowrap snap-center ${reportTab === 'kpi' ? 'bg-white text-pink-600 shadow-sm' : 'text-slate-500 hover:text-slate-700'}`}>
            <LayoutDashboard size={18} /> สรุปภาพรวม (KPIs)
        </button>
        <button onClick={() => setReportTab('mental')} className={`flex-1 py-3 px-4 rounded-2xl flex items-center justify-center gap-2 text-sm font-bold transition-all whitespace-nowrap snap-center ${reportTab === 'mental' ? 'bg-white text-blue-600 shadow-sm' : 'text-slate-500 hover:text-slate-700'}`}>
            <Activity size={18} /> สุขภาพจิต (Mental)
        </button>
        <button onClick={() => setReportTab('behavior')} className={`flex-1 py-3 px-4 rounded-2xl flex items-center justify-center gap-2 text-sm font-bold transition-all whitespace-nowrap snap-center ${reportTab === 'behavior' ? 'bg-white text-emerald-600 shadow-sm' : 'text-slate-500 hover:text-slate-700'}`}>
            <Users size={18} /> พฤติกรรม (Behavior)
        </button>
        <button onClick={() => setReportTab('policy')} className={`flex-1 py-3 px-4 rounded-2xl flex items-center justify-center gap-2 text-sm font-bold transition-all whitespace-nowrap snap-center ${reportTab === 'policy' ? 'bg-white text-indigo-600 shadow-sm' : 'text-slate-500 hover:text-slate-700'}`}>
            <Bot size={18} /> บทวิเคราะห์ AI & นโยบาย
        </button>
      </div>

      {/* Interactive Content Area */}
      <div className="bg-white p-6 md:p-8 rounded-2xl shadow-sm border border-slate-100">
         {reportTab === 'kpi' && (
            <div className="space-y-8 animate-in fade-in slide-in-from-bottom-4 duration-500">
               {renderKPIs()}
            </div>
         )}
         
         {reportTab === 'mental' && (
            <div className="space-y-8 animate-in fade-in slide-in-from-bottom-4 duration-500">
               {renderTable()}
            </div>
         )}

         {reportTab === 'behavior' && (
            <div className="space-y-8 animate-in fade-in slide-in-from-bottom-4 duration-500">
               {renderBehavior()}
            </div>
         )}

         {reportTab === 'policy' && (
            <div className="space-y-8 animate-in fade-in slide-in-from-bottom-4 duration-500">
               <div className="space-y-6">
                 <h3 className="text-lg font-black text-indigo-800 flex items-center gap-2 border-b border-indigo-100 pb-3">
                   <Users size={24} /> บทวิเคราะห์ความสัมพันธ์ (เพศ/อายุ)
                 </h3>
                 <div className="space-y-4">
                   {demoData.insights.map((text, idx) => (
                      <div key={`demo-${idx}`} className="flex gap-4 items-start bg-indigo-50/50 p-5 rounded-2xl border border-indigo-100">
                         <div className="w-8 h-8 rounded-full bg-indigo-100 text-indigo-600 flex items-center justify-center font-bold shrink-0">{idx + 1}</div>
                         <p className="text-slate-700 text-sm leading-relaxed pt-1.5">{text}</p>
                      </div>
                   ))}
                 </div>
                 
                 <h3 className="text-lg font-black text-indigo-800 flex items-center gap-2 border-b border-indigo-100 pb-3 mt-6">
                   <Bot size={24} /> บทวิเคราะห์ AI เชิงลึกรายประเด็น
                 </h3>
                 <div className="space-y-4">
                   {aiInsightTexts.map((text, idx) => (
                      <div key={`insight-${idx}`} className="flex gap-4 items-start bg-indigo-50/50 p-5 rounded-2xl border border-indigo-100">
                         <div className="w-8 h-8 rounded-full bg-indigo-100 text-indigo-600 flex items-center justify-center font-bold shrink-0">{idx + 1}</div>
                         <p className="text-slate-700 text-sm leading-relaxed pt-1.5">{text}</p>
                      </div>
                   ))}
                 </div>
               </div>

               <div className="space-y-6">
                 <h3 className="text-lg font-black text-blue-800 flex items-center gap-2 border-b border-blue-100 pb-3">
                   <Lightbulb size={24} /> ข้อเสนอแนะนโยบายสำหรับผู้บริหาร
                 </h3>
                 <div className="space-y-4">
                   {recommendations.map((rec, idx) => (
                      <div key={`rec-${idx}`} className="bg-blue-50/50 p-5 rounded-2xl border border-blue-100">
                         <h4 className="font-bold text-blue-700 mb-2">{rec.title}</h4>
                         <p className="text-slate-700 text-sm leading-relaxed">{rec.text}</p>
                      </div>
                   ))}
                 </div>
               </div>
            </div>
         )}
      </div>

      {/* ---------------------------------------------------------
          HIDDEN PRINTABLE VIEW (Continuous layout for PDF Export) 
          --------------------------------------------------------- */}
      <div className="fixed top-[9999px] left-[9999px] w-[794px] pointer-events-none z-[-100]">
        <div ref={printRef} className="w-[794px] flex flex-col">
            
           {/* PAGE 1: KPIs & Mental */}
           <div className="w-[794px] min-h-[1123px] bg-white print-container p-12 text-slate-800 flex flex-col box-border" style={{ fontFamily: 'Kanit, sans-serif' }}>
               <div className="text-center space-y-1.5 border-b-2 border-slate-800 pb-4 mb-8 shrink-0">
                  <h1 className="text-2xl font-black text-slate-900 tracking-wide">รายงานสรุปผลสัมฤทธิ์ทางการประเมินผู้บริหาร</h1>
                  <p className="text-lg font-bold text-slate-600">โครงการพัฒนาทักษะชีวิตและสุขภาพจิตเยาวชน</p>
                  <p className="text-xs text-slate-500 font-medium">ข้อมูลประมวลผล ณ วันที่ {new Date().toLocaleDateString('th-TH', { year: 'numeric', month: 'long', day: 'numeric' })}</p>
               </div>
               
               <div className="space-y-4 shrink-0 flex-grow">
                 <h2 className="text-xl font-black text-pink-700 flex items-center gap-2 border-l-4 border-pink-500 pl-3 mb-6">สรุปภาพรวม (KPIs) และ สุขภาพจิต (Mental)</h2>
                 {renderKPIs(true)}
               </div>

               <div className="mt-auto pt-6 border-t border-slate-100 shrink-0 text-center text-xs text-slate-400">
                  เอกสารฉบับนี้จัดทำโดยระบบอัตโนมัติ สำหรับใช้เป็นข้อมูลประกอบการตัดสินใจระดับบริหาร (หน้า 1/4)
               </div>
           </div>

           {/* PAGE 2: Behavior */}
           <div className="w-[794px] min-h-[1123px] bg-white print-container p-12 text-slate-800 flex flex-col box-border" style={{ fontFamily: 'Kanit, sans-serif' }}>
               <div className="text-center space-y-1.5 border-b-2 border-slate-800 pb-4 mb-8 shrink-0">
                  <h1 className="text-2xl font-black text-slate-900 tracking-wide">รายงานสรุปผลสัมฤทธิ์ทางการประเมินผู้บริหาร</h1>
                  <p className="text-lg font-bold text-slate-600">โครงการพัฒนาทักษะชีวิตและสุขภาพจิตเยาวชน</p>
                  <p className="text-xs text-slate-500 font-medium">ข้อมูลประมวลผล ณ วันที่ {new Date().toLocaleDateString('th-TH', { year: 'numeric', month: 'long', day: 'numeric' })}</p>
               </div>
               
               <div className="space-y-4 shrink-0 flex-grow">
                 <h2 className="text-xl font-black text-emerald-700 flex items-center gap-2 border-l-4 border-emerald-500 pl-3 mb-6">รายงานข้อมูลพฤติกรรม (Behavior)</h2>
                 {renderBehavior(true)}
               </div>

               <div className="mt-auto pt-6 border-t border-slate-100 shrink-0 text-center text-xs text-slate-400">
                  เอกสารฉบับนี้จัดทำโดยระบบอัตโนมัติ สำหรับใช้เป็นข้อมูลประกอบการตัดสินใจระดับบริหาร (หน้า 2/4)
               </div>
           </div>

           {/* PAGE 3: Table (Summary by Affiliation) */}
           <div className="w-[794px] min-h-[1123px] bg-white print-container p-12 text-slate-800 flex flex-col box-border" style={{ fontFamily: 'Kanit, sans-serif' }}>
               <div className="text-center space-y-1.5 border-b-2 border-slate-800 pb-4 mb-8 shrink-0">
                  <h1 className="text-2xl font-black text-slate-900 tracking-wide">รายงานสรุปผลสัมฤทธิ์ทางการประเมินผู้บริหาร</h1>
                  <p className="text-lg font-bold text-slate-600">โครงการพัฒนาทักษะชีวิตและสุขภาพจิตเยาวชน</p>
                  <p className="text-xs text-slate-500 font-medium">ข้อมูลประมวลผล ณ วันที่ {new Date().toLocaleDateString('th-TH', { year: 'numeric', month: 'long', day: 'numeric' })}</p>
               </div>
               
               <div className="space-y-4 shrink-0 flex-grow">
                 <h2 className="text-xl font-black text-blue-700 flex items-center gap-2 border-l-4 border-blue-500 pl-3 mb-6">สถิติแยกตามหน่วยงาน (สรุปยอด)</h2>
                 {renderTable(true)}
               </div>

               <div className="mt-auto pt-6 border-t border-slate-100 shrink-0 text-center text-xs text-slate-400">
                  เอกสารฉบับนี้จัดทำโดยระบบอัตโนมัติ สำหรับใช้เป็นข้อมูลประกอบการตัดสินใจระดับบริหาร (หน้า 3/4)
               </div>
           </div>

           {/* PAGE 4: Policy & AI Analysis */}
           <div className="w-[794px] min-h-[1123px] bg-white print-container p-12 text-slate-800 flex flex-col box-border" style={{ fontFamily: 'Kanit, sans-serif' }}>
               <div className="text-center space-y-1.5 border-b-2 border-slate-800 pb-4 mb-8 shrink-0">
                  <h1 className="text-2xl font-black text-slate-900 tracking-wide">รายงานสรุปผลสัมฤทธิ์ทางการประเมินผู้บริหาร</h1>
                  <p className="text-lg font-bold text-slate-600">โครงการพัฒนาทักษะชีวิตและสุขภาพจิตเยาวชน</p>
                  <p className="text-xs text-slate-500 font-medium">ข้อมูลประมวลผล ณ วันที่ {new Date().toLocaleDateString('th-TH', { year: 'numeric', month: 'long', day: 'numeric' })}</p>
               </div>
               
               <div className="space-y-6 shrink-0 flex-grow">
                 <h2 className="text-xl font-black text-indigo-700 flex items-center gap-2 border-l-4 border-indigo-500 pl-3 mb-6">บทวิเคราะห์แนวโน้ม และข้อเสนอแนะสำหรับผู้บริหาร</h2>
                 
                 <h3 className="font-bold text-slate-700 mt-4">บทวิเคราะห์ความสัมพันธ์ประชากรศาสตร์ (เพศ และ อายุ)</h3>
                 <div className="grid grid-cols-1 gap-3 mb-6">
                     {demoData.insights.map((text, idx) => (
                        <div key={`demo-${idx}`} className="flex gap-3 items-start bg-slate-50 p-4 rounded-xl border border-slate-200 break-inside-avoid shadow-sm">
                           <div className="w-6 h-6 rounded-full bg-indigo-100 text-indigo-600 flex items-center justify-center font-bold shrink-0 text-xs">{idx + 1}</div>
                           <p className="text-slate-700 text-xs leading-relaxed pt-1">{text}</p>
                        </div>
                     ))}
                 </div>

                 <h3 className="font-bold text-slate-700 mt-4">บทวิเคราะห์ AI เชิงลึกรายประเด็น</h3>
                 <div className="grid grid-cols-1 gap-3 mb-6">
                     {aiInsightTexts.map((text, idx) => (
                        <div key={`pdf-demo-${idx}`} className="flex gap-3 items-start bg-slate-50 p-4 rounded-xl border border-slate-200 break-inside-avoid shadow-sm">
                           <div className="w-6 h-6 rounded-full bg-indigo-100 text-indigo-600 flex items-center justify-center font-bold shrink-0 text-xs">{idx + 1}</div>
                           <p className="text-slate-700 text-xs leading-relaxed pt-1">{text}</p>
                        </div>
                     ))}
                 </div>

                 <h3 className="font-bold text-slate-700 mt-6">ข้อเสนอแนะนโยบายสำหรับผู้บริหาร</h3>
                 <div className="grid grid-cols-1 gap-4">
                     {recommendations.map((rec, idx) => (
                        <div key={`pdf-rec-${idx}`} className="bg-slate-50 p-5 rounded-xl border border-slate-200 shadow-sm break-inside-avoid">
                           <h4 className="font-bold text-slate-800 text-sm mb-1">{rec.title}</h4>
                           <p className="text-slate-600 text-[12px] leading-relaxed">{rec.text}</p>
                        </div>
                     ))}
                 </div>
               </div>
               
               <div className="mt-auto pt-6 border-t border-slate-100 shrink-0 text-center text-xs text-slate-400">
                  เอกสารฉบับนี้จัดทำโดยระบบอัตโนมัติ สำหรับใช้เป็นข้อมูลประกอบการตัดสินใจระดับบริหาร (หน้า 4/4)
               </div>
           </div>

        </div>
      </div>

    </div>
  );
}
