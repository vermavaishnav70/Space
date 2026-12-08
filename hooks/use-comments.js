import { create } from "zustand";

export const useComments = create((set) => ({
  isOpen: false,
  draftQuote: null, // { quote: string, blockId?: string } | null
  onOpen: () => set({ isOpen: true }),
  onClose: () => set({ isOpen: false }),
  onToggle: () => set((state) => ({ isOpen: !state.isOpen })),
  openWithQuote: (draftQuote) => set({ isOpen: true, draftQuote }),
  clearDraftQuote: () => set({ draftQuote: null }),
}));
