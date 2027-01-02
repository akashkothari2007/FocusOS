import { useState, useEffect, useRef, useCallback } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '../api';

const SEPARATOR = '----------';
const SEP_REGEX = /^-{10,}$/m;

function splitSections(text) {
  if (!text) return [''];
  const parts = text.split(SEP_REGEX).map((s) => s.replace(/^\n/, '').replace(/\n$/, ''));
  return parts.length ? parts : [''];
}

function joinSections(sections) {
  return sections.join(`\n${SEPARATOR}\n`);
}

function autoGrow(el) {
  if (!el) return;
  el.style.height = 'auto';
  el.style.height = el.scrollHeight + 'px';
}

function handleBulletKeys(e) {
  const ta = e.target;
  const { selectionStart, selectionEnd, value } = ta;

  // Find current line
  const before = value.slice(0, selectionStart);
  const lineStart = before.lastIndexOf('\n') + 1;
  const lineEnd = value.indexOf('\n', selectionStart);
  const line = value.slice(lineStart, lineEnd === -1 ? value.length : lineEnd);

  // Match bullet with any indent: "  - text"
  const bulletMatch = line.match(/^(\s*)-\s(.*)/);

  if (e.key === 'Enter' && !e.shiftKey && bulletMatch) {
    e.preventDefault();
    const indent = bulletMatch[1];
    const content = bulletMatch[2];

    // Empty bullet → remove it and exit list mode
    if (!content.trim()) {
      const newValue = value.slice(0, lineStart) + value.slice(lineEnd === -1 ? value.length : lineEnd);
      const newPos = lineStart;
      setNativeValue(ta, newValue, newPos);
      return;
    }

    // Continue bullet at same indent
    const insert = `\n${indent}- `;
    const newValue = value.slice(0, selectionStart) + insert + value.slice(selectionEnd);
    const newPos = selectionStart + insert.length;
    setNativeValue(ta, newValue, newPos);
    return;
  }

  if (e.key === 'Tab' && bulletMatch) {
    e.preventDefault();
    const indent = bulletMatch[1];

    if (e.shiftKey) {
      // Un-indent: remove up to 2 spaces
      const removeCount = indent.length >= 2 ? 2 : indent.length;
      if (removeCount === 0) return;
      const newValue = value.slice(0, lineStart) + line.slice(removeCount) + value.slice(lineEnd === -1 ? value.length : lineEnd);
      const newPos = Math.max(lineStart, selectionStart - removeCount);
      setNativeValue(ta, newValue, newPos);
    } else {
      // Indent: add 2 spaces
      const newValue = value.slice(0, lineStart) + '  ' + line + value.slice(lineEnd === -1 ? value.length : lineEnd);
      const newPos = selectionStart + 2;
      setNativeValue(ta, newValue, newPos);
    }
    return;
  }

  // Tab with no bullet — still prevent default to avoid focus loss
  if (e.key === 'Tab') {
    e.preventDefault();
    const insert = '  ';
    const newValue = value.slice(0, selectionStart) + insert + value.slice(selectionEnd);
    setNativeValue(ta, newValue, selectionStart + 2);
    return;
  }

  // Cmd+Shift+X — toggle ~~strikethrough~~ on current line
  if (e.key === 'x' && e.metaKey && e.shiftKey) {
    e.preventDefault();
    const lineContent = line;
    const end = lineEnd === -1 ? value.length : lineEnd;
    let newLine;
    if (lineContent.startsWith('~~') && lineContent.endsWith('~~')) {
      newLine = lineContent.slice(2, -2);
    } else {
      newLine = `~~${lineContent}~~`;
    }
    const newValue = value.slice(0, lineStart) + newLine + value.slice(end);
    const newPos = lineStart + newLine.length;
    setNativeValue(ta, newValue, newPos);
  }
}

function setNativeValue(ta, value, cursorPos) {
  // Use native setter to trigger React's onChange
  const nativeSetter = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value').set;
  nativeSetter.call(ta, value);
  ta.dispatchEvent(new Event('input', { bubbles: true }));
  // Set cursor after React processes the event
  requestAnimationFrame(() => {
    ta.selectionStart = cursorPos;
    ta.selectionEnd = cursorPos;
  });
}

function SectionTextarea({ value, onChange, onRemove, placeholder, canRemove }) {
  const ref = useRef(null);

  useEffect(() => autoGrow(ref.current), [value]);

  return (
    <div className="plan-section">
      <textarea
        ref={ref}
        className="plan-section-textarea"
        value={value}
        onChange={(e) => onChange(e.target.value)}
        onKeyDown={handleBulletKeys}
        placeholder={placeholder}
        rows={1}
      />
      {canRemove && (
        <button className="plan-section-remove" onClick={onRemove} title="Remove section">
          &times;
        </button>
      )}
    </div>
  );
}

export default function DailyPlan() {
  const queryClient = useQueryClient();
  const debounceRef = useRef(null);
  const initialized = useRef(false);

  const { data: queryData } = useQuery({
    queryKey: ['plan'],
    queryFn: () => api.getPlan().then((d) => d.content),
    staleTime: Infinity,
  });

  const [sections, setSections] = useState(() => splitSections(queryData ?? ''));

  useEffect(() => {
    if (queryData !== undefined && !initialized.current) {
      setSections(splitSections(queryData));
      initialized.current = true;
    }
  }, [queryData]);

  const save = useCallback((newSections) => {
    const raw = joinSections(newSections);
    clearTimeout(debounceRef.current);
    debounceRef.current = setTimeout(() => {
      api.updatePlan(raw);
      queryClient.setQueryData(['plan'], raw);
    }, 600);
  }, [queryClient]);

  function updateSection(index, value) {
    setSections((prev) => {
      const next = [...prev];
      next[index] = value;
      save(next);
      return next;
    });
  }

  function addSection() {
    setSections((prev) => {
      const next = [...prev, ''];
      save(next);
      return next;
    });
  }

  function removeSection(index) {
    setSections((prev) => {
      if (prev.length <= 1) return prev;
      const next = prev.filter((_, i) => i !== index);
      save(next);
      return next;
    });
  }

  return (
    <div className="daily-plan-area">
      {sections.map((sec, i) => (
        <SectionTextarea
          key={i}
          value={sec}
          onChange={(val) => updateSection(i, val)}
          onRemove={() => removeSection(i)}
          placeholder="Write something..."
          canRemove={sections.length > 1}
        />
      ))}
      <button className="plan-add-section" onClick={addSection}>
        + Add section
      </button>
    </div>
  );
}
