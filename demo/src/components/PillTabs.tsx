import { motion } from 'motion/react';

export interface PillTabOption<T extends string> {
  id: T;
  label: string;
}

interface PillTabsProps<T extends string> {
  tabs: PillTabOption<T>[];
  activeTab: T;
  onChange: (id: T) => void;
  layoutId?: string;
}

export function PillTabs<T extends string>({
  tabs,
  activeTab,
  onChange,
  layoutId = 'editorial-tab-underline',
}: PillTabsProps<T>) {
  return (
    <div role="tablist" className="flex w-full gap-6 border-b border-[#282622]">
      {tabs.map((tab) => {
        const isActive = tab.id === activeTab;
        return (
          <button
            key={tab.id}
            role="tab"
            type="button"
            aria-selected={isActive}
            onClick={() => onChange(tab.id)}
            className={`relative min-h-[44px] cursor-pointer pb-2.5 text-[14px] font-semibold tracking-[-0.01em] transition-colors duration-150 ${
              isActive ? 'text-[#f2ede4]' : 'text-[#7c766d] hover:text-[#a19b91]'
            }`}
          >
            {tab.label}
            {isActive && (
              <motion.span
                layoutId={layoutId}
                transition={{ duration: 0.2, ease: [0.23, 1, 0.32, 1] }}
                className="absolute inset-x-0 bottom-[-1px] h-[2px] bg-[#f2ede4]"
              />
            )}
          </button>
        );
      })}
    </div>
  );
}
