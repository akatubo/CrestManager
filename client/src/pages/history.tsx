import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { useAuth } from "@/hooks/use-auth";
import { Header } from "@/components/layout/header";
import { BottomNavigation } from "@/components/layout/bottom-navigation";
import { Card, CardContent } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { History, Search, Calendar, CheckCircle, Clock, XCircle } from "lucide-react";
import { showDate } from "@/lib/format";
import type { MaintenanceRequest } from "@shared/schema";

export default function HistoryPage() {
  const { user } = useAuth();
  const [searchTerm, setSearchTerm] = useState("");
  const [timeFilter, setTimeFilter] = useState<string>("all");

  const { data: requests = [], isLoading } = useQuery<MaintenanceRequest[]>({
    queryKey: ["/api/maintenance"],
  });

  // Filter completed requests
  const completedRequests = requests.filter(request => request.status === "closed");

  // Apply search filter
  const searchFiltered = completedRequests.filter(request =>
    request.title.toLowerCase().includes(searchTerm.toLowerCase()) ||
    request.description.toLowerCase().includes(searchTerm.toLowerCase()) ||
    (request.location && request.location.toLowerCase().includes(searchTerm.toLowerCase()))
  );

  // Apply time filter
  const timeFiltered = searchFiltered.filter(request => {
    const requestDate = new Date(request.createdAt || request.closedAt);
    const now = new Date();
    
    switch (timeFilter) {
      case "today":
        return requestDate.toDateString() === now.toDateString();
      case "week":
        const weekAgo = new Date(now.getTime() - 7 * 24 * 60 * 60 * 1000);
        return requestDate >= weekAgo;
      case "month":
        const monthAgo = new Date(now.getTime() - 30 * 24 * 60 * 60 * 1000);
        return requestDate >= monthAgo;
      default:
        return true;
    }
  });

  const getPriorityColor = (priority: string) => {
    switch (priority) {
      case "high": return "bg-red-500";
      case "medium": return "bg-yellow-500";
      case "low": return "bg-green-500";
      default: return "bg-gray-500";
    }
  };

  const getCompletionTime = (request: MaintenanceRequest) => {
    if (request.closedAt && request.createdAt) {
      const start = new Date(request.createdAt);
      const end = new Date(request.closedAt);
      const diffHours = Math.floor((end.getTime() - start.getTime()) / (1000 * 60 * 60));
      
      if (diffHours < 24) {
        return `${diffHours}h`;
      } else {
        const diffDays = Math.floor(diffHours / 24);
        return `${diffDays}d`;
      }
    }
    return "N/A";
  };

  if (isLoading) {
    return (
      <div className="app-container">
        <Header title="History" showBack={true} />
        <div className="p-4 pb-nav">
          <div className="space-y-4">
            {[...Array(5)].map((_, i) => (
              <div key={i} className="bg-white rounded-lg p-4 shadow-sm border animate-pulse">
                <div className="h-4 bg-gray-200 rounded mb-2"></div>
                <div className="h-3 bg-gray-200 rounded mb-2"></div>
                <div className="h-3 bg-gray-200 rounded w-1/3"></div>
              </div>
            ))}
          </div>
        </div>
        <BottomNavigation role="maintenance_staff" active="history" />
      </div>
    );
  }

  return (
    <div className="app-container">
      <Header 
        title="Work History" 
        showBack={true}
        bgColor="bg-maintenance"
      />
      
      <div className="p-4 pb-nav">
        {/* Search Bar */}
        <div className="relative mb-4">
          <Input
            aria-label="Search finished jobs" placeholder="Search finished jobs…"
            value={searchTerm}
            onChange={(e) => setSearchTerm(e.target.value)}
            className="pl-10"
          />
          <Search className="w-4 h-4 absolute left-3 top-1/2 transform -translate-y-1/2 text-gray-400" />
        </div>

        {/* Time Filter */}
        <Tabs defaultValue="all" value={timeFilter} onValueChange={setTimeFilter} className="mb-6">
          <TabsList className="grid grid-cols-4 w-full">
            <TabsTrigger value="all" className="text-xs">All</TabsTrigger>
            <TabsTrigger value="today" className="text-xs">Today</TabsTrigger>
            <TabsTrigger value="week" className="text-xs">Week</TabsTrigger>
            <TabsTrigger value="month" className="text-xs">Month</TabsTrigger>
          </TabsList>
        </Tabs>

        {/* Stats Cards */}
        <div className="grid grid-cols-3 gap-3 mb-6">
          <Card>
            <CardContent className="p-3 text-center">
              <CheckCircle className="w-5 h-5 text-green-600 mx-auto mb-1" />
              <p className="text-lg font-bold text-gray-900">{completedRequests.length}</p>
              <p className="text-xs text-gray-600">Completed</p>
            </CardContent>
          </Card>
          
          <Card>
            <CardContent className="p-3 text-center">
              <Clock className="w-5 h-5 text-blue-600 mx-auto mb-1" />
              <p className="text-lg font-bold text-gray-900">
                {completedRequests.length > 0 
                  ? Math.round(completedRequests.reduce((acc, req) => {
                      const hours = req.closedAt && req.createdAt 
                        ? (new Date(req.closedAt).getTime() - new Date(req.createdAt).getTime()) / (1000 * 60 * 60)
                        : 0;
                      return acc + hours;
                    }, 0) / completedRequests.length)
                  : 0
                }h
              </p>
              <p className="text-xs text-gray-600">Avg Time</p>
            </CardContent>
          </Card>
          
          <Card>
            <CardContent className="p-3 text-center">
              <Calendar className="w-5 h-5 text-maintenance mx-auto mb-1" />
              <p className="text-lg font-bold text-gray-900">
                {completedRequests.filter(req => {
                  const reqDate = new Date(req.closedAt || req.createdAt);
                  return reqDate.toDateString() === new Date().toDateString();
                }).length}
              </p>
              <p className="text-xs text-gray-600">Today</p>
            </CardContent>
          </Card>
        </div>

        {/* History List */}
        {timeFiltered.length === 0 ? (
          <div className="text-center py-8">
            <div className="text-gray-400 mb-4">
              <History className="w-12 h-12 mx-auto" />
            </div>
            <h3 className="text-lg font-semibold text-gray-900 mb-2">
              No completed work orders
            </h3>
            <p className="text-gray-600">
              {searchTerm 
                ? "Try adjusting your search terms"
                : "Completed work orders will appear here"
              }
            </p>
          </div>
        ) : (
          <div className="space-y-3">
            {timeFiltered.map((request) => (
              <Card key={request.id} className="hover:shadow-md transition-shadow">
                <CardContent className="p-4">
                  <div className="flex items-start justify-between mb-3">
                    <div className="flex-1 min-w-0">
                      <div className="flex items-start justify-between mb-2">
                        <h4 className="font-medium text-gray-900 truncate">
                          {request.title}
                        </h4>
                        <Badge className={`${getPriorityColor(request.priority)} text-white text-xs ml-2`}>
                          {request.priority}
                        </Badge>
                      </div>
                      
                      <p className="text-sm text-gray-600 mb-2 line-clamp-2">
                        {request.description}
                      </p>
                      
                      {request.location && (
                        <p className="text-sm text-gray-500 mb-2">
                          {request.location}
                        </p>
                      )}
                    </div>
                  </div>
                  
                  <div className="flex items-center justify-between pt-3 border-t border-gray-100">
                    <div className="flex items-center space-x-4 text-xs text-gray-500">
                      <span className="flex items-center">
                        <CheckCircle className="w-3 h-3 mr-1 text-green-600" />
                        Completed
                      </span>
                      <span>
                        {request.closedAt 
                          ? showDate(request.closedAt)
                          : showDate(request.createdAt)
                        }
                      </span>
                    </div>
                    
                    <div className="flex items-center space-x-2">
                      <Badge variant="outline" className="text-xs">
                        {getCompletionTime(request)}
                      </Badge>
                    </div>
                  </div>
                </CardContent>
              </Card>
            ))}
          </div>
        )}
      </div>

      <BottomNavigation role="maintenance_staff" active="history" />
    </div>
  );
}