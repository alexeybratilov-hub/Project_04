export const Z_INDEX = {
  sticky: 'z-20',
  topbar: 'z-50',
  /** Затемнение под off-canvas навигацией (<1024): выше topbar, ниже самой панели. */
  navOverlay: 'z-[85]',
  /** Off-canvas навигация (<1024): выше затемнения, ниже popover и модалок. */
  navDrawer: 'z-[90]',
  popover: 'z-[80]',
  modal: 'z-[100]',
  modalNested: 'z-[130]',
  confirm: 'z-[160]',
  toast: 'z-[200]'
} as const;
