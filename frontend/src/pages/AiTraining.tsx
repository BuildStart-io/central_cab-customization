import { useEffect, useMemo, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/hooks/useAuth";
import { useStaffAccess } from "@/hooks/useStaffAccess";
import DashboardLayout from "@/components/layout/DashboardLayout";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Badge } from "@/components/ui/badge";
import { useToast } from "@/hooks/use-toast";
import {
  Plus,
  Pencil,
  Trash2,
  Loader2,
  BrainCircuit,
  Search,
  BookOpen,
  Sparkles,
} from "lucide-react";

export type KnowledgeCategory = "general" | "hire" | "rent_a_car" | "driver_hire";

export const KNOWLEDGE_CATEGORIES = [
  { id: "general", label: "General", icon: "📌", description: "Company info, policies & all services" },
  { id: "hire", label: "Hire (Cabs)", icon: "🚖", description: "Cabs, transport rides & trip rules" },
  { id: "rent_a_car", label: "Rent a Car", icon: "🚗", description: "Self-drive, deposits & rentals" },
  { id: "driver_hire", label: "Driver Hire", icon: "👨‍✈️", description: "Personal driver & rider rules" },
] as const;

interface KnowledgeTopic {
  id: string;
  user_id: string;
  topic: string;
  category: string;
  content: string;
  is_active: boolean;
  priority: number;
  created_at: string;
  updated_at: string;
}

const RECOMMENDED_CONTEXT_CHARS = 14000;

export default function AiTraining() {
  const [topics, setTopics] = useState<KnowledgeTopic[]>([]);
  const [loading, setLoading] = useState(true);
  const [dialogOpen, setDialogOpen] = useState(false);
  const [editingTopic, setEditingTopic] = useState<KnowledgeTopic | null>(null);
  const [saving, setSaving] = useState(false);
  const [activeTab, setActiveTab] = useState<string>("all");
  const [searchQuery, setSearchQuery] = useState("");
  const { toast } = useToast();
  const { user } = useAuth();
  const { effectiveUserId } = useStaffAccess();

  // Form state
  const [topic, setTopic] = useState("");
  const [category, setCategory] = useState<string>("general");
  const [content, setContent] = useState("");
  const [priority, setPriority] = useState<string>("0");
  const [isActive, setIsActive] = useState(true);

  const fetchTopics = async () => {
    try {
      const { data, error } = await supabase
        .schema("central_cab")
        .from("ai_knowledge_topics")
        .select("*")
        .order("priority", { ascending: false })
        .order("updated_at", { ascending: false });

      if (error) throw error;
      setTopics((data as KnowledgeTopic[]) || []);
    } catch (error: any) {
      toast({
        title: "Error loading AI Training topics",
        description: error.message,
        variant: "destructive",
      });
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchTopics();
  }, []);

  const resetForm = () => {
    setTopic("");
    setCategory(activeTab === "all" ? "general" : activeTab);
    setContent("");
    setPriority("0");
    setIsActive(true);
    setEditingTopic(null);
  };

  const openAddDialog = () => {
    resetForm();
    setCategory(activeTab === "all" ? "general" : activeTab);
    setDialogOpen(true);
  };

  const openEditDialog = (item: KnowledgeTopic) => {
    setEditingTopic(item);
    setTopic(item.topic);
    setCategory(item.category || "general");
    setContent(item.content);
    setPriority(String(item.priority ?? 0));
    setIsActive(item.is_active);
    setDialogOpen(true);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmedTopic = topic.trim();
    const trimmedContent = content.trim();
    if (!trimmedTopic || !trimmedContent) {
      toast({
        title: "Missing details",
        description: "Please enter both a Topic title and its content.",
        variant: "destructive",
      });
      return;
    }

    setSaving(true);
    try {
      const payload = {
        topic: trimmedTopic,
        category: category || "general",
        content: trimmedContent,
        priority: Number.isFinite(Number(priority)) ? Number(priority) : 0,
        is_active: isActive,
        user_id: effectiveUserId || user!.id,
      };

      if (editingTopic) {
        const { error } = await supabase
          .schema("central_cab")
          .from("ai_knowledge_topics")
          .update(payload)
          .eq("id", editingTopic.id);
        if (error) throw error;
        toast({ title: "AI Training topic updated" });
      } else {
        const { error } = await supabase
          .schema("central_cab")
          .from("ai_knowledge_topics")
          .insert([payload]);
        if (error) throw error;
        toast({ title: "AI Training topic added" });
      }

      setDialogOpen(false);
      resetForm();
      fetchTopics();
    } catch (error: any) {
      toast({
        title: "Error saving topic",
        description: error.message,
        variant: "destructive",
      });
    } finally {
      setSaving(false);
    }
  };

  const handleToggleActive = async (item: KnowledgeTopic) => {
    try {
      const { error } = await supabase
        .schema("central_cab")
        .from("ai_knowledge_topics")
        .update({ is_active: !item.is_active })
        .eq("id", item.id);
      if (error) throw error;
      setTopics((prev) =>
        prev.map((t) => (t.id === item.id ? { ...t, is_active: !t.is_active } : t))
      );
      toast({
        title: !item.is_active ? "Topic enabled for AI" : "Topic paused",
      });
    } catch (error: any) {
      toast({
        title: "Error updating status",
        description: error.message,
        variant: "destructive",
      });
    }
  };

  const handleDelete = async (id: string) => {
    if (!confirm("Are you sure you want to delete this AI Training topic?")) return;
    try {
      const { error } = await supabase
        .schema("central_cab")
        .from("ai_knowledge_topics")
        .delete()
        .eq("id", id);
      if (error) throw error;
      toast({ title: "AI Training topic deleted" });
      fetchTopics();
    } catch (error: any) {
      toast({
        title: "Error deleting topic",
        description: error.message,
        variant: "destructive",
      });
    }
  };

  const filteredTopics = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return topics.filter((t) => {
      const matchesTab = activeTab === "all" || (t.category || "general") === activeTab;
      if (!matchesTab) return false;
      if (!q) return true;
      return (
        t.topic.toLowerCase().includes(q) ||
        t.content.toLowerCase().includes(q)
      );
    });
  }, [topics, activeTab, searchQuery]);

  const getCategoryCount = (catId: string) => {
    if (catId === "all") return topics.length;
    return topics.filter((t) => (t.category || "general") === catId).length;
  };

  const activeTopicsCount = topics.filter((t) => t.is_active).length;
  const activeTotalChars = topics
    .filter((t) => t.is_active)
    .reduce((sum, t) => sum + (t.topic?.length || 0) + (t.content?.length || 0), 0);

  const renderCategoryBadge = (cat?: string | null) => {
    switch (cat) {
      case "hire":
        return (
          <Badge variant="outline" className="bg-amber-50 text-amber-700 border-amber-200 gap-1 text-xs font-medium">
            🚖 Hire
          </Badge>
        );
      case "rent_a_car":
        return (
          <Badge variant="outline" className="bg-blue-50 text-blue-700 border-blue-200 gap-1 text-xs font-medium">
            🚗 Rent a Car
          </Badge>
        );
      case "driver_hire":
        return (
          <Badge variant="outline" className="bg-emerald-50 text-emerald-700 border-emerald-200 gap-1 text-xs font-medium">
            👨‍✈️ Driver Hire
          </Badge>
        );
      case "general":
      default:
        return (
          <Badge variant="outline" className="bg-purple-50 text-purple-700 border-purple-200 gap-1 text-xs font-medium">
            📌 General
          </Badge>
        );
    }
  };

  return (
    <DashboardLayout>
      <div className="space-y-6">
        {/* Header */}
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div>
            <h1 className="text-2xl sm:text-3xl font-bold tracking-tight flex items-center gap-2">
              <BrainCircuit className="h-7 w-7 text-primary" />
              AI Training
            </h1>
            <p className="text-muted-foreground text-sm sm:text-base mt-0.5">
              Add topics and paste all related details below — the AI bot reads them to answer customer questions naturally.
            </p>
          </div>
          <Button onClick={openAddDialog} className="w-full sm:w-auto shadow-sm">
            <Plus className="mr-2 h-4 w-4" />
            Add Topic
          </Button>
        </div>

        {/* Helpful Banner */}
        <div className="rounded-lg border border-primary/20 bg-primary/5 p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs sm:text-sm">
          <div className="flex items-start gap-2.5">
            <Sparkles className="h-4 w-4 text-primary shrink-0 mt-0.5" />
            <div className="space-y-0.5">
              <p className="font-medium text-foreground">
                No need to write Q&amp;A questions — just enter a Topic (මාතෘකාව) and paste all details (විස්තර) underneath.
              </p>
              <p className="text-muted-foreground text-xs">
                Active topics are automatically sent to OpenRouter AI alongside your FAQs whenever customers ask questions in Sinhala, Singlish, or English.
              </p>
            </div>
          </div>
          <div className="flex items-center gap-2 shrink-0 text-xs">
            <Badge variant="secondary">
              {activeTopicsCount} Active
            </Badge>
            <Badge
              variant="outline"
              className={
                activeTotalChars > RECOMMENDED_CONTEXT_CHARS
                  ? "border-amber-400 text-amber-700 bg-amber-50"
                  : ""
              }
            >
              {activeTotalChars.toLocaleString()} / {RECOMMENDED_CONTEXT_CHARS.toLocaleString()} chars
            </Badge>
          </div>
        </div>

        {/* Add / Edit Dialog */}
        <Dialog
          open={dialogOpen}
          onOpenChange={(open) => {
            setDialogOpen(open);
            if (!open) resetForm();
          }}
        >
          <DialogContent className="max-w-2xl max-h-[90vh] overflow-y-auto">
            <DialogHeader>
              <DialogTitle>
                {editingTopic ? "Edit AI Training Topic" : "Add AI Training Topic"}
              </DialogTitle>
              <DialogDescription>
                Enter a topic heading (මාතෘකාව) and paste all information belonging under it.
              </DialogDescription>
            </DialogHeader>
            <form onSubmit={handleSubmit} className="space-y-4">
              <div className="space-y-2">
                <Label htmlFor="kb-topic" className="font-semibold">
                  Topic / Heading (මාතෘකාව) *
                </Label>
                <Input
                  id="kb-topic"
                  value={topic}
                  onChange={(e) => setTopic(e.target.value)}
                  placeholder="e.g., Airport Transfer Details / ගුවන්තොටුපළ ගමන් විස්තර"
                  required
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div className="space-y-2">
                  <Label htmlFor="kb-category">Category</Label>
                  <Select value={category} onValueChange={setCategory}>
                    <SelectTrigger id="kb-category" className="bg-background">
                      <SelectValue placeholder="Select category" />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="general">📌 General (All Services)</SelectItem>
                      <SelectItem value="hire">🚖 Hire (Cabs / Transport)</SelectItem>
                      <SelectItem value="rent_a_car">🚗 Rent a Car</SelectItem>
                      <SelectItem value="driver_hire">👨‍✈️ Driver Hire</SelectItem>
                    </SelectContent>
                  </Select>
                </div>

                <div className="space-y-2">
                  <Label htmlFor="kb-priority">Priority (Optional)</Label>
                  <Input
                    id="kb-priority"
                    type="number"
                    min={0}
                    max={100}
                    value={priority}
                    onChange={(e) => setPriority(e.target.value)}
                    placeholder="0"
                  />
                  <p className="text-[11px] text-muted-foreground">
                    Higher priority topics are kept first if total notes get very large.
                  </p>
                </div>
              </div>

              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <Label htmlFor="kb-content" className="font-semibold">
                    Content / Details (විස්තර) *
                  </Label>
                  <span className="text-xs text-muted-foreground">
                    {content.length.toLocaleString()} chars
                  </span>
                </div>
                <Textarea
                  id="kb-content"
                  value={content}
                  onChange={(e) => setContent(e.target.value)}
                  placeholder="Paste all rules, notes, bullet points, timings, vehicle details, or policies under this topic..."
                  rows={10}
                  className="resize-y font-normal leading-relaxed"
                  required
                />
              </div>

              <div className="flex items-center space-x-2 pt-1">
                <Switch
                  id="kb-active"
                  checked={isActive}
                  onCheckedChange={setIsActive}
                />
                <Label htmlFor="kb-active">
                  Active (Include in AI replies)
                </Label>
              </div>

              <div className="flex justify-end gap-2 pt-2">
                <Button type="button" variant="outline" onClick={() => setDialogOpen(false)}>
                  Cancel
                </Button>
                <Button type="submit" disabled={saving}>
                  {saving ? (
                    <>
                      <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                      Saving...
                    </>
                  ) : editingTopic ? (
                    "Update Topic"
                  ) : (
                    "Save Topic"
                  )}
                </Button>
              </div>
            </form>
          </DialogContent>
        </Dialog>

        {/* Topics Card */}
        <Card className="border-border/60 shadow-sm">
          <CardHeader className="pb-3 border-b space-y-3">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div>
                <CardTitle className="text-lg">Training Topics &amp; Notes</CardTitle>
                <CardDescription>
                  Organize your business knowledge by topic for the OpenRouter AI assistant
                </CardDescription>
              </div>
              <div className="relative w-full sm:w-64">
                <Search className="h-4 w-4 text-muted-foreground absolute left-2.5 top-2.5" />
                <Input
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Search topics or notes..."
                  className="pl-8 h-9 text-sm"
                />
              </div>
            </div>

            <Tabs value={activeTab} onValueChange={setActiveTab} className="w-full">
              <TabsList className="grid grid-cols-2 sm:grid-cols-5 h-auto p-1 bg-muted/60 gap-1">
                <TabsTrigger value="all" className="py-2 text-xs sm:text-sm flex items-center justify-center gap-1.5">
                  <span>📑</span>
                  <span>All</span>
                  <Badge variant="secondary" className="ml-1 h-5 px-1.5 text-[10px] bg-background">
                    {getCategoryCount("all")}
                  </Badge>
                </TabsTrigger>
                <TabsTrigger value="general" className="py-2 text-xs sm:text-sm flex items-center justify-center gap-1.5">
                  <span>📌</span>
                  <span>General</span>
                  <Badge variant="secondary" className="ml-1 h-5 px-1.5 text-[10px] bg-background">
                    {getCategoryCount("general")}
                  </Badge>
                </TabsTrigger>
                <TabsTrigger value="hire" className="py-2 text-xs sm:text-sm flex items-center justify-center gap-1.5">
                  <span>🚖</span>
                  <span>Hire</span>
                  <Badge variant="secondary" className="ml-1 h-5 px-1.5 text-[10px] bg-background">
                    {getCategoryCount("hire")}
                  </Badge>
                </TabsTrigger>
                <TabsTrigger value="rent_a_car" className="py-2 text-xs sm:text-sm flex items-center justify-center gap-1.5">
                  <span>🚗</span>
                  <span>Rent a Car</span>
                  <Badge variant="secondary" className="ml-1 h-5 px-1.5 text-[10px] bg-background">
                    {getCategoryCount("rent_a_car")}
                  </Badge>
                </TabsTrigger>
                <TabsTrigger value="driver_hire" className="py-2 text-xs sm:text-sm flex items-center justify-center gap-1.5 col-span-2 sm:col-span-1">
                  <span>👨‍✈️</span>
                  <span>Driver Hire</span>
                  <Badge variant="secondary" className="ml-1 h-5 px-1.5 text-[10px] bg-background">
                    {getCategoryCount("driver_hire")}
                  </Badge>
                </TabsTrigger>
              </TabsList>
            </Tabs>
          </CardHeader>

          <CardContent className="pt-6">
            {loading ? (
              <div className="flex items-center justify-center py-12">
                <Loader2 className="h-8 w-8 animate-spin text-muted-foreground" />
              </div>
            ) : filteredTopics.length === 0 ? (
              <div className="text-center py-12 space-y-3">
                <BookOpen className="h-12 w-12 mx-auto text-muted-foreground/60" />
                <p className="text-muted-foreground font-medium">
                  {searchQuery.trim()
                    ? "No matching AI Training topics found."
                    : "No AI Training topics added yet."}
                </p>
                {!searchQuery.trim() && (
                  <Button variant="outline" size="sm" onClick={openAddDialog}>
                    <Plus className="mr-1.5 h-3.5 w-3.5" />
                    Add Your First Topic
                  </Button>
                )}
              </div>
            ) : (
              <div className="grid grid-cols-1 gap-4">
                {filteredTopics.map((item) => (
                  <div
                    key={item.id}
                    className={`rounded-lg border p-4 space-y-3 transition-colors ${
                      item.is_active ? "bg-card" : "bg-muted/30 opacity-80"
                    }`}
                  >
                    <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
                      <div className="space-y-1 min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-2">
                          {renderCategoryBadge(item.category)}
                          {item.priority > 0 && (
                            <Badge variant="secondary" className="text-[10px]">
                              Priority {item.priority}
                            </Badge>
                          )}
                          <span className="text-[11px] text-muted-foreground">
                            {item.content.length.toLocaleString()} chars
                          </span>
                        </div>
                        <h3 className="font-semibold text-base break-words">{item.topic}</h3>
                      </div>

                      <div className="flex items-center gap-2 shrink-0">
                        <div className="flex items-center gap-1.5 mr-1">
                          <Switch
                            checked={item.is_active}
                            onCheckedChange={() => handleToggleActive(item)}
                            aria-label={`Toggle ${item.topic}`}
                          />
                          <span className="text-xs text-muted-foreground">
                            {item.is_active ? "Active" : "Paused"}
                          </span>
                        </div>
                        <Button
                          variant="ghost"
                          size="icon"
                          className="h-8 w-8"
                          onClick={() => openEditDialog(item)}
                          title="Edit topic"
                        >
                          <Pencil className="h-4 w-4" />
                        </Button>
                        <Button
                          variant="ghost"
                          size="icon"
                          className="h-8 w-8"
                          onClick={() => handleDelete(item.id)}
                          title="Delete topic"
                        >
                          <Trash2 className="h-4 w-4 text-destructive" />
                        </Button>
                      </div>
                    </div>

                    <div className="rounded-md bg-muted/40 border border-border/50 p-3 text-sm whitespace-pre-wrap break-words max-h-48 overflow-y-auto leading-relaxed">
                      {item.content}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </CardContent>
        </Card>
      </div>
    </DashboardLayout>
  );
}
