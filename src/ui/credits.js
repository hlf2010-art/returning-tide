// Everything the game ships that someone else made, or that a tool made under its own terms, and the credit each
// one's licence asks for. Shown in Settings under "Credits" (index.html #credits, filled by main.js); the music has
// its own list (engine/speakers.js). tests/credits.test.mjs fails if a licensed asset ships without its entry here.
// Sources: README.md "Credits", docs/sound.md, public/models/cars/CREDITS.md, public/rooms/CREDITS.md,
// public/fonts/LICENSE.md, public/people/LICENSE-Rocketbox.md.
const B = (zh, en) => ({ zh, en });

export const CREDITS = [
  {
    id: 'kokoro',
    what: B('原版全部配音、收款播报、人群低语与晚上十点的惊叹声、地铁广播', 'Original voice tracks, payment speakers, crowd murmur, 22:00 sigh and metro announcements'),
    who: 'Kokoro-82M by hexgrad',
    licence: B('Apache-2.0', 'Apache-2.0'),
    url: 'https://huggingface.co/hexgrad/Kokoro-82M', licenceUrl: 'https://www.apache.org/licenses/LICENSE-2.0',
    files: ['public/ambience/murmur.mp3', 'public/ambience/lights-out.mp3', 'public/ambience/pay', 'public/voice'],
  },
  {
    id: 'lin-zh',
    what: B('老林中文配音，使用本地模型合成的原创虚构声线', 'Old Lin’s Chinese dialogue, a fictional voice designed and synthesized locally'),
    who: 'Returning Tide · Qwen3-TTS VoiceDesign + Base by Qwen',
    licence: B('语音模型采用 Apache-2.0', 'Voice model under Apache-2.0'),
    url: 'https://huggingface.co/Qwen/Qwen3-TTS-12Hz-1.7B-VoiceDesign', licenceUrl: 'https://www.apache.org/licenses/LICENSE-2.0',
    files: ['public/voice/lin-zh'],
  },
  {
    id: 'synth',
    what: B('背景环境声（车流、江水、船、风）与喘气声，由程序合成', 'The background beds (traffic, river, boats, wind) and Ji Bai\'s breathing, synthesised in code'),
    who: 'Made for this game (tools/voice/ambience.py, tools/voice/breath.py; the crowd bed layers the Kokoro murmur)',
    licence: B('随游戏', 'Part of the game'),
    url: null, licenceUrl: null,
    files: ['public/ambience/beds', 'public/ambience/breath', 'public/film/ambience.mp3'],
  },
  {
    id: 'bund-scan',
    what: B('外滩路面、石材与叶片扫描材质', 'Bund paving, stone and foliage scans'),
    who: 'Poly Haven · Rob Tuytel · Dimitrios Savva · Charlotte Baglioni · Dario Barresi · ambientCG',
    licence: B('CC0 公共领域', 'CC0 1.0'),
    url: './paving/CREDITS.md', licenceUrl: 'https://creativecommons.org/publicdomain/zero/1.0/',
    files: ['public/paving'],
  },
  {
    id: 'day-sky',
    what: B('白天的高动态范围天空', 'Daylight sky radiance'),
    who: 'Greg Zaal · Jarod Guest · Poly Haven · Kloofendal 48d Partly Cloudy (Pure Sky)',
    licence: B('CC0 公共领域', 'CC0 1.0'),
    url: 'https://polyhaven.com/a/kloofendal_48d_partly_cloudy_puresky', licenceUrl: 'https://creativecommons.org/publicdomain/zero/1.0/',
    files: ['public/skyline/day.webp'],
  },
  {
    id: 'first-light',
    what: B('《外滩晨光》合成镜头与浦东幕墙材质，参考游戏画面及外滩照片', 'First Light and Pudong façade materials, synthesized from game views and a Bund photo reference'),
    who: 'Returning Tide · OpenAI image generation · Depth Anything V2 Small · “Shanghai skyline from the bund” (Wikimedia Commons)',
    licence: B('参考照片采用 CC0，深度模型采用 Apache-2.0', 'Reference photo under CC0, depth model under Apache-2.0'),
    url: 'https://commons.wikimedia.org/wiki/File:Shanghai_skyline_from_the_bund.jpg', licenceUrl: 'https://creativecommons.org/publicdomain/zero/1.0/',
    files: ['public/skyline/shanghai.jpg', 'public/film/A.webp', 'public/film/B.webp', 'public/film/C.webp', 'public/film/A.bin', 'public/film/B.bin', 'public/film/C.bin', 'public/skyline/panels.webp'],
  },
  {
    id: 'byd-han',
    what: B('路上的电动轿车（去掉了厂标）', 'The electric saloons in traffic (badges removed)'),
    who: '"Byd Han" by MattDoesBlender (Sketchfab); changed: scaled, interior and badges removed, simplified',
    licence: B('CC BY 4.0', 'CC BY 4.0'),
    url: 'https://sketchfab.com/3d-models/f7ee6b12224543c38f17f9122b4f1eaf', licenceUrl: 'https://creativecommons.org/licenses/by/4.0/',
    files: ['public/models/cars/byd-han.glb', 'public/models/cars/byd-han-far.glb'],
  },
  {
    id: 'strale',
    what: B('汉口路上那辆超跑（科尔维纳 Strale）的车身', 'The supercar on Hankou Road (the Corvina Strale)'),
    who: '"Car Concept" by the Khronos Group, from the CC0 "Free Concept Car 004" by Unity Fan; changed: logos removed, materials and glass changed, simplified',
    licence: B('CC BY 4.0', 'CC BY 4.0'),
    url: 'https://github.com/KhronosGroup/glTF-Sample-Assets/tree/main/Models/CarConcept', licenceUrl: 'https://creativecommons.org/licenses/by/4.0/',
    files: ['public/models/cars/strale.glb'],
  },
  {
    id: 'rocketbox',
    what: B('行人和部分角色的模型与动作', 'People and their animations'),
    who: 'Microsoft Rocketbox avatars, Copyright (c) 2020 Microsoft',
    licence: B('MIT', 'MIT'),
    url: 'https://github.com/microsoft/Microsoft-Rocketbox', licenceUrl: './people/LICENSE-Rocketbox.md',
    files: ['public/people/LICENSE-Rocketbox.md', 'public/film/run.webp'],
  },
  {
    id: 'hunyuan',
    what: B('季白和顾念的 3D 模型（由角色设定图生成）', 'Ji Bai\'s and Gu Nian\'s 3D models (generated from their character sheets)'),
    who: 'Generated on the Tencent Hunyuan 3D website (3d.hunyuan.tencent.com)',
    licence: B('腾讯混元 3D 网站用户协议', 'Tencent Hunyuan 3D website user agreement'),
    url: 'https://3d.hunyuan.tencent.com', licenceUrl: null,
    files: ['public/people/player.glb', 'public/people/gunian.glb'],
  },
  {
    id: 'chatgpt',
    what: B('角色设定图、头像与表情（季白、顾念、许知微、林予安）', 'The character sheets, portraits and expressions (Ji Bai, Gu Nian, Xu Zhiwei, Lin Yu\'an)'),
    who: 'Generated with ChatGPT (OpenAI)',
    licence: B('OpenAI 使用条款（生成内容归用户所有）', 'OpenAI Terms of Use (output owned by the user)'),
    url: 'https://chatgpt.com', licenceUrl: 'https://openai.com/policies/row-terms-of-use/',
    files: ['public/people/jibai', 'public/people/gunian', 'public/people/zhiwei', 'public/people/yuan'],
  },
  {
    id: 'osm',
    what: B('南京东路的店铺位置、陆家嘴的建筑轮廓与高度', 'Nanjing Road\'s shop positions, Lujiazui\'s building footprints and heights'),
    who: '© OpenStreetMap contributors',
    licence: B('ODbL 1.0', 'ODbL 1.0'),
    url: 'https://www.openstreetmap.org/copyright', licenceUrl: 'https://opendatacommons.org/licenses/odbl/1-0/',
    files: ['src/world/lujiazuiOsm.js', 'src/world/njShops.js'],
  },
  {
    id: 'polyhaven',
    what: B('路面、石材等照片材质，橱窗里的店内全景', 'Photographed surfaces, and the shop interiors seen through the windows'),
    who: 'Poly Haven',
    licence: B('CC0（公共领域）', 'CC0 (public domain)'),
    url: 'https://polyhaven.com', licenceUrl: 'https://polyhaven.com/license',
    files: ['public/textures', 'public/rooms'],
  },
  {
    id: 'fonts',
    what: B('字体：马善政、Caveat、思源宋体、思源黑体、Cormorant Garamond、Limelight、Poiret One、站酷小薇', 'Fonts: Ma Shan Zheng, Caveat, Noto Serif SC, Noto Sans SC, Cormorant Garamond, Limelight, Poiret One, ZCOOL XiaoWei'),
    who: 'Their authors (see the licence file)',
    licence: B('SIL Open Font License 1.1', 'SIL Open Font License 1.1'),
    url: 'https://openfontlicense.org', licenceUrl: './fonts/LICENSE.md',
    files: ['public/fonts'],
  },
  {
    id: 'east-is-red',
    what: B('海关大楼的报时曲《东方红》', 'The Customs House chimes, "The East Is Red"'),
    who: 'Traditional Shaanbei folk melody, played as synthesised chimes',
    licence: B('公共领域', 'Public domain'),
    url: null, licenceUrl: null,
    files: [],
  },
  {
    id: 'three',
    what: B('3D 引擎', 'The 3D engine'),
    who: 'three.js authors',
    licence: B('MIT', 'MIT'),
    url: 'https://threejs.org', licenceUrl: 'https://github.com/mrdoob/three.js/blob/dev/LICENSE',
    files: [],
  },
  {
    id: 'webllm',
    what: B('可选的浏览器内对话模型（开启时由浏览器下载，不随游戏分发）', 'The optional in-browser conversation model (downloaded by your browser when you turn it on; not bundled)'),
    who: 'WebLLM (MLC) running Qwen2.5-1.5B-Instruct',
    licence: B('Apache-2.0', 'Apache-2.0'),
    url: 'https://github.com/mlc-ai/web-llm', licenceUrl: 'https://www.apache.org/licenses/LICENSE-2.0',
    files: [],
  },
];

const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const link = (text, href) => (href ? `<a href="${esc(href)}" target="_blank" rel="noopener">${esc(text)}</a>` : esc(text));

// the credits as <li> items, in a language ('zh' or 'en')
export function creditsHtml(lang = 'en') {
  const L = (b) => b[lang] || b.en;
  return CREDITS.map((c) => `<li>${esc(L(c.what))} · ${link(c.who, c.url)} · ${link(L(c.licence), c.licenceUrl)}</li>`).join('');
}
