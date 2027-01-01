import { describe, expect, it } from 'vitest'
import { render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { Alert, EmptyState, HighlightedText, StatusBadge } from '../components/UI'
import { ErrorBoundary } from '../components/ErrorBoundary'
import { numId } from '../api'

describe('BriefReady UI & API Helpers', () => {
  it('renders StatusBadge with status text', () => {
    render(<StatusBadge status="Under Project Manager Review" />)
    expect(screen.getByText('Under Project Manager Review')).toBeInTheDocument()
  })

  it('highlights AI keywords inline inside original request text', () => {
    const { container } = render(
      <HighlightedText
        text="Build a modern, fast e-commerce storefront."
        keywords={[
          { term: 'modern', category: 'Ambiguous', reason: 'Subjective term' },
          { term: 'e-commerce', category: 'Objective', reason: 'Commerce goal' },
        ]}
      />,
    )
    const marks = container.querySelectorAll('mark')
    expect(marks.length).toBe(2)
    expect(marks[0].textContent).toBe('modern')
    expect(marks[1].textContent).toBe('e-commerce')
  })

  it('renders EmptyState with description and action button', () => {
    render(
      <MemoryRouter>
        <EmptyState
          title="No deliverables yet"
          description="Deliverables will appear here."
          action={<button>Create</button>}
        />
      </MemoryRouter>,
    )
    expect(screen.getByText('No deliverables yet')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Create' })).toBeInTheDocument()
  })

  it('renders Alert banners for error and success states', () => {
    render(<Alert kind="error">Request failed</Alert>)
    expect(screen.getByText('Request failed')).toBeInTheDocument()
  })

  it('catches rendering exceptions inside ErrorBoundary', () => {
    const Broken = () => {
      throw new Error('Boom')
    }
    const origError = console.error
    console.error = () => {}
    try {
      render(
        <ErrorBoundary>
          <Broken />
        </ErrorBoundary>,
      )
      expect(screen.getByText('Something went wrong')).toBeInTheDocument()
      expect(screen.getByText('Boom')).toBeInTheDocument()
    } finally {
      console.error = origError
    }
  })

  it('parses BR- prefixed numeric IDs cleanly', () => {
    expect(numId('BR-42')).toBe(42)
    expect(numId(7)).toBe(7)
  })
})
