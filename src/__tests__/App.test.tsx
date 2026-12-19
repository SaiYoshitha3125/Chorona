import { describe, expect, it, beforeEach } from 'vitest';
import { render, screen, fireEvent, within } from '@testing-library/react';
import { App } from '@/App';
import { useEditorStore } from '@/store/useEditorStore';

describe('Chorona Phase 1 MVP App Shell', () => {
  beforeEach(() => {
    useEditorStore.getState().resetToDemo();
  });

  it('renders the MVP workspace, edits text, adds clips, and supports Undo/Redo & Export modal', () => {
    render(<App />);

    expect(screen.getByText('Chorona')).toBeInTheDocument();
    expect(screen.getByTestId('schema-status')).toHaveTextContent('Schema Valid');
    const timeline = screen.getByTestId('timeline-panel');
    expect(timeline).toBeInTheDocument();

    const undoBtn = screen.getByTestId('undo-btn');
    const redoBtn = screen.getByTestId('redo-btn');
    expect(undoBtn).toBeDisabled();
    expect(redoBtn).toBeDisabled();

    // Add a new text clip from Media Pool
    fireEvent.click(screen.getByTestId('add-text-clip-btn'));
    expect(undoBtn).not.toBeDisabled();
    expect(within(timeline).getByText('Title #3')).toBeInTheDocument();

    // Edit text in Inspector
    const textArea = screen.getByTestId('text-clip-editor') as HTMLTextAreaElement;
    fireEvent.change(textArea, { target: { value: 'Hello Chorona MVP' } });
    expect(within(timeline).getByText('Hello Chorona MVP')).toBeInTheDocument();

    // Undo text edit, then undo clip creation
    fireEvent.click(undoBtn);
    expect(within(timeline).getByText('Title #3')).toBeInTheDocument();

    fireEvent.click(undoBtn);
    expect(within(timeline).queryByText('Title #3')).not.toBeInTheDocument();
    expect(redoBtn).not.toBeDisabled();

    // Redo clip creation
    fireEvent.click(redoBtn);
    expect(within(timeline).getByText('Title #3')).toBeInTheDocument();

    // Open Export modal
    fireEvent.click(screen.getByTestId('open-export-btn'));
    expect(screen.getByRole('heading', { name: /Export & Share/i })).toBeInTheDocument();
  });
});
