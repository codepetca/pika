import { render } from '@testing-library/react'
import type { ReactElement } from 'react'
import { TooltipProvider } from '@/ui'

export function renderWithTooltips(ui: ReactElement) {
  return render(ui, { wrapper: TooltipProvider })
}
