import type { AudioFormat, Mp3Bitrate, ProviderId, StyleTag } from './types';

/** 界面各处显示的引擎简称。 */
export const PROVIDER_NAMES: Record<ProviderId, string> = {
  mimo: 'MiMo',
  fish: 'Fish Audio',
};

// ---------------------------------------------------------------- MiMo 预置音色

export interface MimoPreset {
  id: string;
  name: string;
  lang: 'zh' | 'en';
  gender: '女' | '男' | '';
}

export const MIMO_PRESETS: MimoPreset[] = [
  { id: 'mimo_default', name: 'MiMo 默认', lang: 'zh', gender: '' },
  { id: '冰糖', name: '冰糖', lang: 'zh', gender: '女' },
  { id: '茉莉', name: '茉莉', lang: 'zh', gender: '女' },
  { id: '苏打', name: '苏打', lang: 'zh', gender: '男' },
  { id: '白桦', name: '白桦', lang: 'zh', gender: '男' },
  { id: 'Mia', name: 'Mia', lang: 'en', gender: '女' },
  { id: 'Chloe', name: 'Chloe', lang: 'en', gender: '女' },
  { id: 'Milo', name: 'Milo', lang: 'en', gender: '男' },
  { id: 'Dean', name: 'Dean', lang: 'en', gender: '男' },
];

export const MIMO_DEFAULT_VOICE_ID = 'mimo_default';

export function mimoSampleSentence(preset: MimoPreset): string {
  return preset.lang === 'zh'
    ? `你好，我是${preset.name}，很高兴为你朗读这段文字。`
    : `Hello, I'm ${preset.name}. This is a short sample of my voice.`;
}

// ---------------------------------------------------------------- Fish 模型

export interface FishModelOption {
  id: string;
  label: string;
  free: boolean;
  note: string;
}

/** 整个 Fish 模型清单只在这里维护，界面上所有下拉都读这张表。 */
export const FISH_MODELS: FishModelOption[] = [
  { id: 's3-pro-free', label: 'S3 Pro · 免费', free: true, note: '最新一代 S3 Pro 的免费版，日常合成首选' },
  { id: 's3-pro', label: 'S3 Pro', free: false, note: '$15 / 百万 UTF-8 字节 · 68 种语言' },
  { id: 's2.1-pro', label: 'S2.1 Pro', free: false, note: '$15 / 百万 UTF-8 字节 · 上一代主力' },
  { id: 's2-pro', label: 'S2 Pro', free: false, note: '$15 / 百万 UTF-8 字节 · 支持多角色对话' },
  { id: 'drama-3', label: 'Drama 3', free: false, note: '$50 / 百万 UTF-8 字节 · 擅长表演式演绎' },
];

export const DEFAULT_FISH_MODEL = 's3-pro-free';

export const FISH_SAMPLE_TEXT = '你好，这是一段试听音频，用来听听当前音色的实际效果。';

// ---------------------------------------------------------------- 输出格式

export const AUDIO_FORMATS: Record<ProviderId, AudioFormat[]> = {
  mimo: ['mp3', 'wav'],
  fish: ['mp3', 'wav', 'opus', 'pcm'],
};

export const FORMAT_LABELS: Record<AudioFormat, string> = {
  mp3: 'MP3',
  wav: 'WAV',
  opus: 'Opus',
  pcm: 'PCM',
};

/** 各格式可选的采样率（Hz）。opus 固定 48k，不提供选择。 */
export function sampleRatesFor(format: AudioFormat): number[] {
  if (format === 'mp3') return [44100, 32000];
  if (format === 'wav' || format === 'pcm') return [44100, 32000, 24000, 16000, 8000];
  return [];
}

export const FISH_MP3_BITRATES: Mp3Bitrate[] = [64, 128, 192];

// ---------------------------------------------------------------- 风格标签

const mimoPrefix = (group: string, labels: string[]): StyleTag[] =>
  labels.map((label) => ({ group, label, text: `(${label})`, placement: 'prefix' }));

const mimoInline = (group: string, labels: string[]): StyleTag[] =>
  labels.map((label) => ({ group, label, text: `（${label}）`, placement: 'inline' }));

/** MiMo：文本开头的 `(风格)` 指定整体风格，正文里任意位置可插入 `（音频标签）`。 */
export const MIMO_STYLE_TAGS: StyleTag[] = [
  ...mimoPrefix('基础情绪', ['开心', '悲伤', '愤怒', '惊讶', '兴奋', '平静', '冷漠']),
  ...mimoPrefix('复合情绪', ['怅然', '欣慰', '无奈', '愧疚', '释然']),
  ...mimoPrefix('整体语调', ['温柔', '高冷', '活泼', '严肃', '慵懒', '俏皮', '深沉', '干练']),
  ...mimoPrefix('音色定位', ['磁性', '醇厚', '清亮', '空灵', '稚嫩', '苍老', '甜美', '沙哑']),
  ...mimoPrefix('人设腔调', ['夹子音', '御姐音', '正太音', '大叔音', '台湾腔']),
  ...mimoPrefix('方言', ['东北话', '四川话', '河南话', '粤语']),
  ...mimoPrefix('特殊', ['唱歌']),
  ...mimoInline('哭笑', ['笑', '轻笑', '大笑', '冷笑', '抽泣', '呜咽', '哽咽']),
  ...mimoInline('气息', ['吸气', '深呼吸', '叹气', '长叹一口气', '喘息', '屏息', '咳嗽']),
  ...mimoInline('情绪', ['紧张', '害怕', '激动', '疲惫', '委屈', '撒娇', '心虚', '震惊', '不耐烦']),
  ...mimoInline('节奏', ['沉默片刻', '语速加快', '放慢语速', '小声', '提高音量']),
  ...mimoInline('语音特征', ['颤抖', '破音', '鼻音', '气声', '沙哑']),
];

const fishTag = (group: string, label: string, tag: string): StyleTag => ({ group, label, text: `[${tag}] `, placement: 'inline' });

/** Fish：S2 / S3 系列用 `[方括号]` 写自然语言提示，放在它所修饰的那句话前面。 */
export const FISH_STYLE_TAGS: StyleTag[] = [
  fishTag('情绪', '开心', 'happy'),
  fishTag('情绪', '难过', 'sad'),
  fishTag('情绪', '生气', 'angry'),
  fishTag('情绪', '兴奋', 'excited'),
  fishTag('情绪', '平静', 'calm'),
  fishTag('情绪', '紧张', 'nervous'),
  fishTag('情绪', '惊讶', 'surprised'),
  fishTag('情绪', '自信', 'confident'),
  fishTag('情绪', '担心', 'worried'),
  fishTag('语气', '耳语', 'whispering'),
  fishTag('语气', '喊叫', 'shouting'),
  fishTag('语气', '轻柔', 'soft tone'),
  fishTag('语气', '强调', 'emphasis'),
  fishTag('语气', '匆忙', 'in a hurry tone'),
  fishTag('拟声', '大笑', 'laughing'),
  fishTag('拟声', '轻笑', 'chuckling'),
  fishTag('拟声', '叹气', 'sighing'),
  fishTag('拟声', '呜咽', 'sobbing'),
  fishTag('拟声', '喘息', 'panting'),
  fishTag('拟声', '倒吸气', 'gasping'),
  fishTag('拟声', '打哈欠', 'yawning'),
  fishTag('拟声', '清嗓', 'clear throat'),
  fishTag('停顿', '短停顿', 'break'),
  fishTag('停顿', '长停顿', 'long-break'),
];

// ---------------------------------------------------------------- 风格预设

/** 创作台右侧的风格预设：点一下把整句指令填进风格输入框，可以在上面继续改。 */
export interface StylePreset {
  label: string;
  text: string;
}

/** MiMo 的风格是给模型的自然语言指令，中文写最顺手。 */
export const MIMO_STYLE_PRESETS: StylePreset[] = [
  { label: '温柔叙事', text: '语速适中，语气温暖自然，像老朋友娓娓道来，句尾略带微笑感。' },
  { label: '新闻播报', text: '吐字清晰沉稳，节奏严谨克制，字正腔圆的新闻播音质感。' },
  { label: '轻快汇报', text: '语调轻快上扬，充满干劲与热情，适合汇报开场。' },
  { label: '低语悬疑', text: '压低嗓音，带一丝神秘与悬疑的氛围，停顿略微拉长。' },
  { label: '自然闲聊', text: '轻松随意的日常口语，自然有生活感，像和朋友聊天。' },
];

/** Fish 的整体风格会以 [提示] 的形式放在文本开头，文档里的示例都是简短的英文提示。 */
export const FISH_STYLE_PRESETS: StylePreset[] = [
  { label: '温柔叙事', text: 'gentle narration, warm and natural' },
  { label: '新闻播报', text: 'professional news anchor, steady and clear' },
  { label: '轻快汇报', text: 'upbeat and energetic presentation' },
  { label: '低语悬疑', text: 'whispering, mysterious and suspenseful' },
  { label: '自然闲聊', text: 'casual and friendly conversation' },
];

// ---------------------------------------------------------------- 音色设计辅助

/** MiMo voicedesign 的 user 消息就是音色描述，这里给出官方文档里的写法示例。 */
export const MIMO_DESIGN_EXAMPLES: { label: string; text: string }[] = [
  {
    label: '简洁描述',
    text: 'Heavy Russian accent, gruff middle-aged male, blunt and matter-of-fact.',
  },
  {
    label: '专业描述',
    text: 'Young female, extreme close-up with a binaural, ear-to-ear ASMR feel. Audible breathing, subtle swallowing, and soft natural lip sounds. She speaks very slowly, creating a deeply relaxing and immersive experience.',
  },
  {
    label: '中文 · 老者',
    text: '一位年迈的老先生，说带北方口音的普通话，语速缓慢而沉稳，嗓音略带沙哑和沧桑感，仿佛一位饱经风霜的老爷爷在讲故事，充满岁月的智慧。',
  },
  {
    label: '中文 · 治愈女声',
    text: '温暖治愈的年轻女声，音色柔软清爽，语速偏慢，像深夜电台主播在轻声念一封来信。',
  },
  {
    label: '中文 · 纪录片',
    text: '低沉磁性的中年男声，气息沉稳，字正腔圆，正在为自然纪录片配音。',
  },
];

/** 一条好的音色描述通常覆盖其中几个维度，点一下把示例短语插入到描述里。 */
export const DESIGN_DIMENSIONS: { label: string; example: string }[] = [
  { label: '性别与年龄', example: '二十多岁的年轻女性' },
  { label: '音色质感', example: '音色丝滑醇厚，带着一点磁性' },
  { label: '情绪语气', example: '温暖而自信' },
  { label: '语速节奏', example: '语速偏慢，吐字从容' },
  { label: '人设风格', example: '像深夜电台主播' },
  { label: '场景描写', example: '正在为自然纪录片配音' },
];

export const DESIGN_PITFALLS = [
  '描述控制在 1–4 句，把核心特征说清楚比堆砌维度更重要。',
  '不要写互相矛盾的特征（例如“稚嫩的童声 + CEO 气场”）。',
  '不要写混响、回声、EQ、压缩这类后期处理词，也不要用“普通的”“正常的”等模糊词。',
  '试听文本要贴合音色，合成效果才最好。',
];

/** Fish 音色设计的 language 提示只接受 BCP-47 标签，这里列出文档给出的几个。 */
export const FISH_DESIGN_LANGUAGES: { value: string; label: string }[] = [
  { value: '', label: '自动' },
  { value: 'zh', label: '中文 zh' },
  { value: 'en', label: '英文 en' },
  { value: 'ja', label: '日文 ja' },
];

/** Fish 的 reference_text 上限按接口参考页取 150 个字符（功能页写的是 300，取更严格的值）。 */
export const FISH_REFERENCE_TEXT_MAX = 150;
