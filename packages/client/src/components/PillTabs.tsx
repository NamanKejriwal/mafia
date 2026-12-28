export interface PillTabOption<T extends string> {
  readonly id: T;
  readonly label: string;
}

export interface PillTabsProps<T extends string> {
  tabs: readonly PillTabOption<T>[];
  activeTab: T;
  onChange: (id: T) => void;
}

export function PillTabs<T extends string>({ tabs, activeTab, onChange }: PillTabsProps<T>) {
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
            className={`relative min-h-[48px] cursor-pointer pb-2.5 text-[14px] font-semibold tracking-[-0.01em] transition-colors duration-150 ${
              isActive ? 'text-[#f2ede4]' : 'text-[#a19b91] hover:text-[#f2ede4]'
            }`}
          >
            {tab.label}
            {isActive && (
              <span
                aria-hidden="true"
                className="animate-rail-in absolute inset-x-0 bottom-[-1px] h-[2px] bg-[#f2ede4]"
              />
            )}
          </button>
        );
      })}
    </div>
  );
}
