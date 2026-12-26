import React from 'react';

export interface ButtonProps extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: 'primary' | 'secondary';
  size?: 'sm' | 'md' | 'lg';
  fullWidth?: boolean;
  children: React.ReactNode;
  'data-testid'?: string;
}

/**
 * Wiederverwendbare Button-Komponente mit fluiden Größen
 * Verwendet Design-System-Variablen für konsistente Abstände
 */
export const Button: React.FC<ButtonProps> = ({
  variant = 'primary',
  size = 'md',
  fullWidth = false,
  className = '',
  children,
  ...props
}) => {
  const baseClasses = 'font-medium transition-all duration-200 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2';
  
  const variantClasses = {
    primary: 'bg-[#63465E] text-[#FFFFFF] hover:bg-[#51394D] active:bg-[#51394D] focus-visible:outline-[#63465E]',
    secondary: 'border border-[#B3C2AB] bg-transparent text-[#302831] hover:bg-[#EDE5EC] focus-visible:outline-[#63465E]',
  };

  const sizeClasses = {
    sm: 'px-3 py-1.5 text-body-small rounded-xl',
    md: 'px-5 py-3.5 text-body rounded-2xl',
    lg: 'px-6 py-4 text-h5 rounded-2xl',
  };

  const widthClass = fullWidth ? 'w-full' : '';

  const testId = props['data-testid'] || (typeof children === 'string' ? `button-${children.toLowerCase().replace(/\s+/g, '-')}` : undefined);
  const { 'data-testid': _, ...restProps } = props;

  return (
    <button
      data-testid={testId}
      className={`${baseClasses} ${variantClasses[variant]} ${sizeClasses[size]} ${widthClass} ${className}`}
      {...restProps}
    >
      {children}
    </button>
  );
};

