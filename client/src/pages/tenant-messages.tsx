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
import { MessageCircle, Send, User } from "lucide-react";

export default function TenantMessages() {
  const { user } = useAuth();
  const { toast } = useToast();
  const [newMessage, setNewMessage] = useState("");
  const [subject, setSubject] = useState("");

  const { data: messages = [], isLoading } = useQuery<any[]>({
    queryKey: ["/api/messages"],
  });

  // First we need to get the property manager/landlord ID for this tenant
  const { data: stats } = useQuery<any>({
    queryKey: ["/api/dashboard/stats"],
  });

  const sendMessageMutation = useMutation({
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
        title: "Message Sent",
        description: "Your message has been sent successfully.",
      });
      queryClient.invalidateQueries({ queryKey: ["/api/messages"] });
      setSubject("");
      setNewMessage("");
    },
    onError: (error: Error) => {
      toast({
        title: "Failed to Send Message",
        description: error.message,
        variant: "destructive",
      });
    },
  });

  const handleSendMessage = async () => {
    console.log("Send message clicked");
    console.log("Subject:", subject);
    console.log("Message:", newMessage);
    console.log("Stats:", stats);
    
    if (!stats?.unit?.propertyId) {
      toast({
        title: "Error",
        description: "Unable to identify property manager. Please contact support.",
        variant: "destructive",
      });
      return;
    }

    // For now, we'll get the property owner ID from the property
    // In a real app, you might have a way to get the property manager specifically
    const messageData = {
      receiverId: "cb5a9d5f-4368-4182-818c-b5538e10c655", // Landlord ID for demo
      subject: subject.trim(),
      content: newMessage.trim(),
    };

    console.log("Sending message data:", messageData);
    sendMessageMutation.mutate(messageData);
  };

  return (
    <div className="app-container">
      <Header 
        title="Messages"
        showBack={true}
        bgColor="bg-tenant"
      />

      <div className="p-4 pb-nav">
        {/* Compose Message */}
        <Card className="mb-4">
          <CardContent className="p-4">
            <h2 className="text-lg font-semibold text-gray-900 mb-4">Send Message</h2>
            <div className="space-y-3">
              <Input
                placeholder="Subject"
                value={subject}
                onChange={(e) => setSubject(e.target.value)}
              />
              <Textarea
                placeholder="Type your message to property manager..."
                value={newMessage}
                onChange={(e) => setNewMessage(e.target.value)}
                rows={4}
              />
              {/* Debug info for button state */}
              <div className="text-xs text-gray-500 mb-2">
                <p>Subject: "{subject}" (length: {subject.length})</p>
                <p>Message: "{newMessage}" (length: {newMessage.length})</p>
                <p>Button enabled: {(!subject.trim() || !newMessage.trim() || sendMessageMutation.isPending) ? "No" : "Yes"}</p>
              </div>
              
              <Button 
                onClick={handleSendMessage}
                className="w-full bg-tenant text-white hover:bg-green-700"
                disabled={!subject.trim() || !newMessage.trim() || sendMessageMutation.isPending}
              >
                <Send className="w-4 h-4 mr-2" />
                {sendMessageMutation.isPending ? "Sending..." : "Send Message"}
              </Button>
            </div>
          </CardContent>
        </Card>

        {/* Message History */}
        <div className="space-y-3">
          <h3 className="font-semibold text-gray-900">Message History</h3>
          
          {isLoading ? (
            <div className="text-center py-8 text-gray-500">Loading messages...</div>
          ) : messages.length > 0 ? (
            messages.map((message) => (
              <Card key={message.id} className={!message.isRead ? "border-tenant border-2" : ""}>
                <CardContent className="p-4">
                  <div className="flex items-start space-x-3">
                    <div className="w-8 h-8 bg-gray-500 rounded-full flex items-center justify-center">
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
                          {message.senderId === user?.id ? "You" : "Property Manager"}
                        </span>
                        {!message.isRead && message.receiverId === user?.id && (
                          <span className="px-2 py-1 bg-tenant text-white text-xs rounded-full">New</span>
                        )}
                      </div>
                    </div>
                  </div>
                </CardContent>
              </Card>
            ))
          ) : (
            <Card>
              <CardContent className="p-8 text-center">
                <MessageCircle className="w-12 h-12 text-gray-400 mx-auto mb-4" />
                <p className="text-gray-500 mb-2">No messages yet</p>
                <p className="text-sm text-gray-400">Send a message to your property manager above</p>
              </CardContent>
            </Card>
          )}
        </div>
      </div>

      <BottomNavigation role="tenant" active="profile" />
    </div>
  );
}