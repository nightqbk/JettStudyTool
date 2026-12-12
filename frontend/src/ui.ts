import { ref } from 'vue'

const PAGER_KEY = 'jett.pagerVisible'

/** 手机上学字页的菜单是否展开；顶部导航和学习范围共用这一个开关。 */
export const studyMenuOpen = ref(false)

/** 字卡底部的翻页行是否显示；手机菜单里可以隐藏，让字卡更专注。 */
function readPagerVisible(): boolean {
  try {
    return localStorage.getItem(PAGER_KEY) !== '0'
  } catch {
    return true
  }
}
export const pagerVisible = ref(readPagerVisible())

export function togglePager(): void {
  pagerVisible.value = !pagerVisible.value
  try {
    localStorage.setItem(PAGER_KEY, pagerVisible.value ? '1' : '0')
  } catch {
    // 隐私模式下存储不可用时，本次仍然有效，只是下次打开页面会重置
  }
}
