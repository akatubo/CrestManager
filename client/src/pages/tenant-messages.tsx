import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { useAuth } from "@/hooks/use-auth";
import { Header } from "@/components/layout/header";
import { BottomNavigation } from "@/components/layout/bottom-navigation";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { MessageCircle, Send, User } from "lucide-react";

export default function TenantMessages() {
  const { user } = useAuth();
  const [newMessage, setNewMessage] = useState("");
  const [subject, setSubject] = useState("");

  const { data: messages = [] } = useQuery<any[]>({
    queryKey: ["/api/messages"],
  });

  const handleSendMessage = () => {
    // This would send the message via API
    console.log("Send message:", { subject, message: newMessage });
    setSubject("");
    setNewMessage("");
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
              <Button 
                onClick={handleSendMessage}
                className="w-full bg-tenant text-white hover:bg-green-700"
                disabled={!subject.trim() || !newMessage.trim()}
              >
                <Send className="w-4 h-4 mr-2" />
                Send Message
              </Button>
            </div>
          </CardContent>
        </Card>

        {/* Message History */}
        <div className="space-y-3">
          <h3 className="font-semibold text-gray-900">Message History</h3>
          
          {messages.length > 0 ? (
            messages.map((message) => (
              <Card key={message.id}>
                <CardContent className="p-4">
                  <div className="flex items-start space-x-3">
                    <div className="w-8 h-8 bg-manager rounded-full flex items-center justify-center">
                      <User className="w-4 h-4 text-white" />
                    </div>
                    <div className="flex-1">
                      <div className="flex items-center justify-between mb-1">
                        <p className="font-medium text-gray-900">{message.subject}</p>
                        <span className="text-xs text-gray-500">
                          {new Date(message.createdAt).toLocaleDateString()}
                        </span>
                      </div>
                      <p className="text-sm text-gray-600">{message.content}</p>
                      <div className="mt-2">
                        <span className="text-xs text-gray-500">
                          From: Property Manager
                        </span>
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
                <p className="text-gray-600">No messages yet</p>
                <p className="text-sm text-gray-500 mt-2">Your conversations with property management will appear here</p>
              </CardContent>
            </Card>
          )}
        </div>
      </div>

      <BottomNavigation role="tenant" active="profile" />
    </div>
  );
}