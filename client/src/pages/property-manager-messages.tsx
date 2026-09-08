import { useState } from "react";
import { useQuery, useMutation } from "@tanstack/react-query";
import { useAuth } from "@/hooks/use-auth";
import { Header } from "@/components/layout/header";
import { BottomNavigation } from "@/components/layout/bottom-navigation";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { useToast } from "@/hooks/use-toast";
import { queryClient } from "@/lib/queryClient";
import { MessageCircle, Send, User, Reply } from "lucide-react";

export default function PropertyManagerMessages() {
  const { user } = useAuth();
  const { toast } = useToast();
  const [replyingTo, setReplyingTo] = useState<string | null>(null);
  const [replyContent, setReplyContent] = useState("");

  const { data: messages = [], isLoading } = useQuery<any[]>({
    queryKey: ["/api/messages"],
  });

  const sendReplyMutation = useMutation({
    mutationFn: async (messageData: any) => {
      const response = await fetch("/api/messages", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
        },
        credentials: "include",
        body: JSON.stringify(messageData),
      });
      
      if (!response.ok) {
        const errorText = await response.text();
        throw new Error(errorText || `Request failed with status ${response.status}`);
      }
      
      return response.json();
    },
    onSuccess: () => {
      toast({
        title: "Reply Sent",
        description: "Your reply has been sent successfully.",
      });
      queryClient.invalidateQueries({ queryKey: ["/api/messages"] });
      setReplyingTo(null);
      setReplyContent("");
    },
    onError: (error: Error) => {
      toast({
        title: "Failed to Send Reply",
        description: error.message,
        variant: "destructive",
      });
    },
  });

  const handleReply = (message: any) => {
    const replyData = {
      receiverId: message.senderId,
      subject: `Re: ${message.subject}`,
      content: replyContent.trim(),
    };

    sendReplyMutation.mutate(replyData);
  };

  const markAsReadMutation = useMutation({
    mutationFn: async (messageId: string) => {
      const response = await fetch(`/api/messages/${messageId}/read`, {
        method: "PATCH",
        credentials: "include",
      });
      
      if (!response.ok) {
        throw new Error("Failed to mark message as read");
      }
      
      return response.json();
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/messages"] });
    },
  });

  const handleMarkAsRead = (messageId: string) => {
    markAsReadMutation.mutate(messageId);
  };

  return (
    <div className="app-container">
      <Header 
        title="Messages"
        showBack={true}
        bgColor="bg-manager"
      />

      <div className="p-4">
        <div className="space-y-3">
          <h3 className="font-semibold text-gray-900">Tenant Messages</h3>
          
          {isLoading ? (
            <div className="text-center py-8 text-gray-500">Loading messages...</div>
          ) : messages.length > 0 ? (
            messages.map((message) => (
              <Card key={message.id} className={!message.isRead && message.receiverId === user?.id ? "border-manager border-2" : ""}>
                <CardContent className="p-4">
                  <div className="space-y-3">
                    <div className="flex items-start space-x-3">
                      <div className="w-8 h-8 bg-tenant rounded-full flex items-center justify-center">
                        <User className="w-4 h-4 text-white" />
                      </div>
                      <div className="flex-1">
                        <div className="flex items-center justify-between mb-1">
                          <h4 className="font-medium text-gray-900">{message.subject}</h4>
                          <span className="text-xs text-gray-500">
                            {new Date(message.createdAt).toLocaleDateString()}
                          </span>
                        </div>
                        <p className="text-sm text-gray-600 mb-2">{message.content}</p>
                        <div className="flex items-center justify-between">
                          <span className="text-xs text-gray-500">
                            {message.senderId === user?.id ? "You" : "Tenant"}
                          </span>
                          <div className="flex items-center space-x-2">
                            {!message.isRead && message.receiverId === user?.id && (
                              <>
                                <span className="px-2 py-1 bg-manager text-white text-xs rounded-full">New</span>
                                <Button
                                  size="sm"
                                  variant="outline"
                                  onClick={() => handleMarkAsRead(message.id)}
                                  className="text-xs"
                                >
                                  Mark Read
                                </Button>
                              </>
                            )}
                            {message.senderId !== user?.id && (
                              <Button
                                size="sm"
                                onClick={() => setReplyingTo(replyingTo === message.id ? null : message.id)}
                                className="bg-manager text-white hover:bg-blue-700"
                              >
                                <Reply className="w-3 h-3 mr-1" />
                                Reply
                              </Button>
                            )}
                          </div>
                        </div>
                      </div>
                    </div>

                    {/* Reply Form */}
                    {replyingTo === message.id && (
                      <div className="mt-4 p-3 bg-gray-50 rounded-lg">
                        <h4 className="font-medium text-gray-900 mb-2">Reply to Tenant</h4>
                        <div className="space-y-3">
                          <Textarea
                            placeholder="Type your reply..."
                            value={replyContent}
                            onChange={(e) => setReplyContent(e.target.value)}
                            rows={3}
                          />
                          <div className="flex space-x-2">
                            <Button 
                              onClick={() => handleReply(message)}
                              disabled={!replyContent.trim() || sendReplyMutation.isPending}
                              className="bg-manager text-white hover:bg-blue-700"
                              size="sm"
                            >
                              <Send className="w-3 h-3 mr-1" />
                              {sendReplyMutation.isPending ? "Sending..." : "Send Reply"}
                            </Button>
                            <Button 
                              onClick={() => {
                                setReplyingTo(null);
                                setReplyContent("");
                              }}
                              variant="outline"
                              size="sm"
                            >
                              Cancel
                            </Button>
                          </div>
                        </div>
                      </div>
                    )}
                  </div>
                </CardContent>
              </Card>
            ))
          ) : (
            <Card>
              <CardContent className="p-8 text-center">
                <MessageCircle className="w-12 h-12 text-gray-400 mx-auto mb-4" />
                <p className="text-gray-500 mb-2">No messages yet</p>
                <p className="text-sm text-gray-400">Messages from tenants will appear here</p>
              </CardContent>
            </Card>
          )}
        </div>
      </div>

      <BottomNavigation role={user?.role || "property_manager"} active="" />
    </div>
  );
}