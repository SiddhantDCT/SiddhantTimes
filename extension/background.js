chrome.runtime.onInstalled.addListener(() => {
  chrome.contextMenus.create({
    id: 'check',
    title: 'Check selection in The Siddhant Times',
    contexts: ['selection'],
  })
})
chrome.action.onClicked.addListener(() =>
  chrome.tabs.create({ url: chrome.runtime.getURL('index.html') }),
)
chrome.contextMenus.onClicked.addListener(async (info) => {
  if (info.menuItemId !== 'check' || !info.selectionText) return
  const key = 'selection-' + crypto.randomUUID()
  await chrome.storage.session.set({ [key]: info.selectionText.trim().slice(0, 12000) })
  try {
    await chrome.tabs.create({ url: chrome.runtime.getURL('index.html') + '#' + key })
  } catch {
    await chrome.storage.session.remove(key)
  }
})
