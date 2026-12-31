import { createContext, useContext, useState, useEffect, ReactNode } from "react";
import { useSiteContent } from "@/hooks/useSiteContent";

interface AnnouncementContextType {
  isVisible: boolean;
  setIsVisible: (value: boolean) => void;
}

const AnnouncementContext = createContext<AnnouncementContextType | undefined>(undefined);

export const AnnouncementProvider = ({ children }: { children: ReactNode }) => {
  const { data: content } = useSiteContent();
  const [isVisible, setIsVisibleState] = useState(false); // Default hidden until loaded

  useEffect(() => {
    if (content?.announcement) {
      try {
        const dismissed = localStorage.getItem("announcement:dismissed") === "true";
        setIsVisibleState(content.announcement.enabled && !dismissed);
      } catch {
        setIsVisibleState(!!content.announcement.enabled);
      }
    }
  }, [content]);

  const setIsVisible = (value: boolean) => {
    setIsVisibleState(value);
    try {
      if (!value) {
        localStorage.setItem("announcement:dismissed", "true");
      } else {
        localStorage.removeItem("announcement:dismissed");
      }
    } catch (_err) { void 0; }
  };

  return (
    <AnnouncementContext.Provider value={{ isVisible, setIsVisible }}>
      {children}
    </AnnouncementContext.Provider>
  );
};

export const useAnnouncement = () => {
  const context = useContext(AnnouncementContext);
  if (!context) {
    throw new Error("useAnnouncement must be used within AnnouncementProvider");
  }
  return context;
};
