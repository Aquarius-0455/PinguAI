import React, { useId } from 'react'

interface PinguLogoProps {
  className?: string
}

/**
 * PinguAI 企鹅 Logo（矢量）。
 * 风格参考 KiroGate：靛蓝 → 紫色渐变主体 + 白色五官。
 * 与 public/favicon.svg 保持同一份图形。
 */
export const PinguLogo: React.FC<PinguLogoProps> = ({ className = 'w-9 h-9' }) => {
  const gid = useId().replace(/:/g, '')
  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      viewBox="0 0 32 32"
      fill="none"
      className={className}
      role="img"
      aria-label="PinguAI"
    >
      <defs>
        <linearGradient id={`body-${gid}`} x1="0%" y1="0%" x2="100%" y2="100%">
          <stop offset="0%" stopColor="#6366f1" />
          <stop offset="100%" stopColor="#8b5cf6" />
        </linearGradient>
      </defs>

      {/* 脚 */}
      <ellipse cx="12" cy="29" rx="3.4" ry="1.5" fill="#f59e0b" />
      <ellipse cx="20" cy="29" rx="3.4" ry="1.5" fill="#f59e0b" />

      {/* 翅膀 */}
      <path d="M7.6 14.5C4 16.5 3.6 21.5 5.8 24.4C8 22.6 8.8 18.6 8.4 14.6Z" fill={`url(#body-${gid})`} />
      <path d="M24.4 14.5C28 16.5 28.4 21.5 26.2 24.4C24 22.6 23.2 18.6 23.6 14.6Z" fill={`url(#body-${gid})`} />

      {/* 身体 */}
      <path
        d="M16 2C9.4 2 6.8 7.6 6.8 13.8C6.8 18.6 5.6 22.6 8 26.4C10.2 29.4 21.8 29.4 24 26.4C26.4 22.6 25.2 18.6 25.2 13.8C25.2 7.6 22.6 2 16 2Z"
        fill={`url(#body-${gid})`}
      />

      {/* 肚皮 */}
      <path
        d="M16 12.2C11.8 12.2 10.2 15.8 10.2 19.6C10.2 24.2 12.6 27.2 16 27.2C19.4 27.2 21.8 24.2 21.8 19.6C21.8 15.8 20.2 12.2 16 12.2Z"
        fill="white"
      />

      {/* 眼睛 */}
      <circle cx="12.6" cy="8.6" r="2.3" fill="white" />
      <circle cx="19.4" cy="8.6" r="2.3" fill="white" />
      <circle cx="13" cy="8.9" r="1.1" fill="#1e1b4b" />
      <circle cx="19" cy="8.9" r="1.1" fill="#1e1b4b" />

      {/* 嘴 */}
      <path d="M13.4 12C14.6 10.9 17.4 10.9 18.6 12C17.8 14.4 14.2 14.4 13.4 12Z" fill="#f59e0b" />
    </svg>
  )
}
