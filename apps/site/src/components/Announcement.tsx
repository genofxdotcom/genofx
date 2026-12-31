import { useAnnouncement } from "@/contexts/AnnouncementContext";
import { useSiteContent } from "@/hooks/useSiteContent";

export const Announcement = () => {
  const { isVisible } = useAnnouncement();
  const { data: content } = useSiteContent();
  
  if (!content || !content.announcement?.enabled || !isVisible) return null;

  return (
    <div 
      className="fixed top-0 left-0 right-0 w-full bg-white text-black py-3 px-4 flex items-center justify-center gap-4 z-[60]"
    >
      <a 
        href={content.announcement.link} 
        className="text-sm md:text-base font-medium hover:opacity-80 transition-opacity text-accent"
      >
        {content.announcement.text}
      </a>
    </div>
  );
};
