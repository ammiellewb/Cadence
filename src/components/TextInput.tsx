import React from 'react'

type TextInputProps = React.InputHTMLAttributes<HTMLInputElement>

const baseStyle: React.CSSProperties = {
  minWidth: 0,
  border: '1px solid var(--color-border)',
  borderRadius: 6,
  background: 'var(--color-surface)',
  color: 'var(--color-text)',
  padding: '7px 10px',
  fontSize: 12,
  fontFamily: 'inherit',
  outline: 'none'
}

export function TextInput({ style, ...props }: TextInputProps) {
  return (
    <input
      {...props}
      style={{
        ...baseStyle,
        ...style
      }}
    />
  )
}
