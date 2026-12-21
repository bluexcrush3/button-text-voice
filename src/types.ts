export type SurveyType = '外部' | '内部' | '傾斜';

export interface BasicInfo {
  projectNumber?: string; // 工番（未入力可）
  houseNumber: number;
  surveyType: SurveyType;
  surveyNumber?: string; // 調査番号（テキスト自由入力、未入力可）
  surveyDate?: string;   // 調査日付 (YYYY-MM-DD)
  investigator: string;
  folderNumber: number;
}

export const getTodayDateString = (): string => {
  const d = new Date();
  const year = d.getFullYear();
  const month = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
};


/**
 * ① 場所グループデータ
 */
export interface LocationData {
  isBuilding: boolean; // 「建物」ボタン (互換性用)
  selectedLocation?: string | null; // 選択された場所名: '建物' | '外構' | '土間' | '塀' | '植込' | '擁壁' | null
  floor1: number;      // 階数① (0 = 未入力)
  floor2: number;      // 階数② (0 = 未入力)
}

export const OPEN_FAILURE_PRESETS = [
  '重し',
  '上ツマリ',
  '下ツマリ',
  '上スリ',
  '下スリ',
  '横アタリ',
  '下アタリ',
  'ガタツキ',
  '全般',
  '鳴り',
  '自動開閉',
] as const;

export type OpenFailurePreset = typeof OPEN_FAILURE_PRESETS[number];

/**
 * ④ 損傷グループの各項目
 */
export interface DamageItem {
  name: string;  // '亀裂', '隙間', 'HC', '欠落', '目地切', '剥離', '開閉不良' など
  valueW: number; // 数値W (W寸法, 0 = 入力なし)
  valueL: number; // 数値L (L寸法, 0 = 入力なし)
  hasL?: boolean; // 数値L入力有無 (「L有」ボタン)
  preset?: string | null; // 全体 / 多数 / 開閉不良の補足（重し、上ツマリ等）
  isLessThan?: boolean; // 「以下」フラグ (<〇〇)
  value?: number; // 互換性用
  directions?: string[]; // 傾斜モード等での方向指定 ['南', '北'] / ['東', '西']
}

export type CustomButtonCategory = '場所' | '階数' | '部位' | '損傷' | '未定義';

export const KANA_GROUPS = ['あ', 'か', 'さ', 'た', 'な', 'は', 'ま', 'や', 'ら', 'わ', 'A'] as const;
export type KanaGroup = typeof KANA_GROUPS[number];

export interface CustomButtonConfig {
  id: string;
  name: string;
  category: CustomButtonCategory;
  isVoice?: boolean;
  kanaGroup?: KanaGroup;
}

export interface LocationCategoryConfig {
  id: string;
  name: string;
  locations: string[]; // 所属する場所名リスト（最大12個、ラジアル表示順）
}

export interface VoiceInputItem {
  id: string;
  text: string;
  category: CustomButtonCategory;
}

export interface LineSelection {
  location: LocationData;
  directions: string[];   // 方向: 最大2つ
  part: string | null;     // 部位: 単一選択 ('壁' | '腰' | '軒' | '屋根')
  damages: DamageItem[];   // 損傷: 最大2つ、各数値(W/L)保持
  situationButton?: '全景' | '現況' | null; // 状況ボタン選択
  situationText?: string;                  // 状況テキスト入力
  memo?: string;                           // メモ入力（ページに対するメモ書き、文字列出力・表示には含めない）
  internalSelections?: string[]; // 内部モード用の選択されたカスタム文字列リスト
  internalDamages?: DamageItem[]; // 内部モード用の損傷詳細情報
  externalSelections?: string[]; // 外部モード用の選択されたカスタム文字列リスト
  externalDamages?: DamageItem[]; // 外部モード用の損傷詳細情報
  inclinationSelections?: string[]; // 傾斜モード用の選択されたカスタム文字列リスト
  inclinationValues?: DamageItem[]; // 傾斜モード用の数値情報
  voiceItems?: VoiceInputItem[]; // 音声入力によって直接追加された文字列リスト
  mode?: SurveyType;           // この行の個別調査モード
}

export interface LineData {
  id: string;
  selection: LineSelection;
}

export interface TabData {
  id: string;
  basicInfo: BasicInfo;
  lines: LineData[];
  currentLineIndex: number;
}

export const INVESTIGATOR_OPTIONS = [
  '畦地',
  '八木',
  '松山',
  '安藤',
  '西村',
  '松本',
  '渡辺',
  '松山拳',
  '高橋',
  '井関',
  '山本',
  '兼松',
  '上田',
];
