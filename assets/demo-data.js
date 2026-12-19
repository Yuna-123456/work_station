/* 演示数据：飞书未接通时使用，界面必须标注"演示数据" */

const DEMO_SUPPLIERS = ['知微传媒', '远景文化', '禾木互动', '青柚数字', '澄观传播']

const DEMO_PUBLISH = [
  { supplier: '知微传媒', account: '内分泌科张医生', platform: '抖音', title: '血糖高别只盯着空腹', fans: 86.4, cost: 12000, play: 32.8, like: 2140, collect: 860, comment: 312 },
  { supplier: '知微传媒', account: '李医生讲代谢', platform: '视频号', title: '餐后血糖高，问题在哪', fans: 41.2, cost: 8500, play: 18.6, like: 980, collect: 420, comment: 96 },
  { supplier: '远景文化', account: '营养师周周', platform: '小红书', title: '控糖三年，我踩过的坑', fans: 53.0, cost: 9800, play: 12.4, like: 1650, collect: 1120, comment: 208 },
  { supplier: '禾木互动', account: '王大夫内分泌', platform: '抖音', title: '这类人群要注意血糖', fans: 120.5, cost: 15600, play: 41.2, like: 2860, collect: 940, comment: 421 },
  { supplier: '青柚数字', account: '控糖日记本', platform: '快手', title: '一个指标看懂血糖控制', fans: 67.8, cost: 7200, play: 22.9, like: 1320, collect: 610, comment: 154 },
]

/* 档期表：应发清单 */
const DEMO_SCHEDULE = [
  { supplier: '知微传媒', account: '内分泌科张医生', platform: '抖音' },
  { supplier: '知微传媒', account: '李医生讲代谢', platform: '视频号' },
  { supplier: '远景文化', account: '营养师周周', platform: '小红书' },
  { supplier: '禾木互动', account: '王大夫内分泌', platform: '抖音' },
  { supplier: '青柚数字', account: '控糖日记本', platform: '快手' },
  { supplier: '澄观传播', account: '代谢病科普站', platform: '抖音' },
  { supplier: '澄观传播', account: '陈医生说健康', platform: '视频号' },
]

/* 竞品演示数据 */
const DEMO_COMPETITORS = [
  { brand: '竞品A', platform: '抖音', posts: 18, play: 210.5, like: 14.2, collect: 5.1, index: 62 },
  { brand: '竞品B', platform: '抖音', posts: 12, play: 158.3, like: 9.8, collect: 3.6, index: 48 },
  { brand: '竞品C', platform: '小红书', posts: 24, play: 96.4, like: 11.5, collect: 7.9, index: 55 },
]

window.DemoData = {
  suppliers: DEMO_SUPPLIERS,
  publish: DEMO_PUBLISH,
  schedule: DEMO_SCHEDULE,
  competitors: DEMO_COMPETITORS,
  isDemo: true,
}
