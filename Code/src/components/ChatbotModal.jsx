// components/ChatbotModal.jsx
import { useState, useEffect, useRef } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import {
  Box,
  IconButton,
  Input,
  Text,
  VStack,
  HStack,
  Spinner,
  useDisclosure,
  useColorModeValue,
  useToast,
  Portal,
} from '@chakra-ui/react';
import { ChevronRightIcon, AddIcon, CloseIcon } from '@chakra-ui/icons';
import MachineLearningIcon from '../assets/machine-learning.png'; // Adjust path as needed
import { chatbotService } from '../services/ChatbotService';

const ChatbotModal = ({ userId = null }) => {
  const { isOpen, onOpen, onClose } = useDisclosure();
  const [messages, setMessages] = useState([]);
  const [inputMessage, setInputMessage] = useState('');
  const [isLoading, setIsLoading] = useState(false);
  const [sessionId, setSessionId] = useState('default');
  const messagesEndRef = useRef(null);
  const toast = useToast();

  const user = JSON.parse(localStorage.getItem('user')) || {};
  const currentUserId = userId || user.id || 'anonymous';

  // Load from sessionStorage on mount (clears on page reload/tab close)
  useEffect(() => {
    const saved = sessionStorage.getItem('chatMessages');
    if (saved) {
      setMessages(JSON.parse(saved));
    }
  }, []);

  // Save to sessionStorage whenever messages change
  useEffect(() => {
    if (messages.length > 0) {
      sessionStorage.setItem('chatMessages', JSON.stringify(messages));
    }
  }, [messages]);

  const scrollToBottom = () => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  };

  useEffect(() => {
    scrollToBottom();
  }, [messages]);

  const handleNewSession = async () => {
    try {
      await chatbotService.newSession(currentUserId);
      setMessages([]);
      sessionStorage.removeItem('chatMessages');
      toast({
        title: 'New Conversation',
        description: 'Started a fresh chat session.',
        status: 'success',
        duration: 3000,
        isClosable: true,
      });
    } catch (error) {
      toast({
        title: 'Session Reset Failed',
        description: 'Could not start new session. Continuing with current.',
        status: 'warning',
        duration: 3000,
        isClosable: true,
      });
    }
  };

  const handleSendMessage = async () => {
    if (!inputMessage.trim() || isLoading) return;

    const userMessage = { message: inputMessage, sender: 'user', timestamp: new Date().toISOString() };
    setMessages(prev => [...prev, userMessage]);
    setInputMessage('');
    setIsLoading(true);

    try {
      const response = await chatbotService.sendMessage(inputMessage, currentUserId);
      const botMessage = {
        message: response.response || response.message,
        sender: 'bot',
        intent: response.intent,
        timestamp: new Date().toISOString(),
      };
      setMessages(prev => [...prev, botMessage]);
    } catch (error) {
      console.error('Chatbot API Error:', error); // Log for debugging
      const errorMessage = {
        message: 'Sorry, I encountered an error. Please check your connection and try again later.',
        sender: 'bot',
        timestamp: new Date().toISOString(),
      };
      setMessages(prev => [...prev, errorMessage]);
      toast({
        title: 'Chatbot Unavailable',
        description: 'The AI service might be down. Messages are still saved locally.',
        status: 'error',
        duration: 5000,
        isClosable: true,
      });
    } finally {
      setIsLoading(false);
    }
  };

  const handleKeyPress = (e) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      handleSendMessage();
    }
  };

  const renderMessageText = (text) => {
    // Simple markdown for bold: **text** -> <strong>text</strong>
    const html = text.replace(/\*\*(.*?)\*\*/g, '<strong>$1</strong>');
    return { __html: html };
  };

  const COLORS = {
    primary: '#2563eb',
    secondary: '#10b981',
    accent: '#6366f1',
    warning: '#f97316',
    lightBg: '#f9fafb',
    textPrimary: '#111827',
    textSecondary: '#6b7280',
    white: '#ffffff',
    border: '#e5e7eb',
    gray: '#f1f5f9',
    botBg: '#e0f2fe',
    userBg: '#dbeafe',
  };

  const textColor = useColorModeValue(COLORS.textPrimary, 'white');
  const cardBg = useColorModeValue('white', 'gray.800');
  const lightBg = useColorModeValue(COLORS.lightBg, 'gray.700');
  const botBubbleBg = useColorModeValue(COLORS.botBg, 'gray.600');
  const userBubbleBg = useColorModeValue(COLORS.userBg, COLORS.primary + '20');

  return (
    <>
      {/* Fixed Chatbot Icon - Bottom Right */}
      <Box
        position="fixed"
        bottom="20px"
        right="20px"
        zIndex={1000}
        onClick={onOpen}
        cursor="pointer"
      >
        <motion.div
          whileHover={{ scale: 1.05 }}
          whileTap={{ scale: 0.95 }}
          transition={{ duration: 0.2 }}
        >
          <IconButton
            size="lg"
            aria-label="Open Chatbot"
            bg="white"
            color="gray.600"
            borderRadius="full"
            boxShadow="lg"
            _hover={{ bg: 'gray.50' }}
            icon={
              <Box
                as="img"
                src={MachineLearningIcon}
                alt="Chatbot"
                w={6}
                h={6}
                borderRadius="full"
                objectFit="cover"
                sx={{ filter: 'brightness(0) saturate(100%) invert(27%) sepia(51%) saturate(2878%) hue-rotate(346deg) brightness(104%) contrast(97%)' }} // Makes it gray/dark for white bg
              />
            }
          />
        </motion.div>
      </Box>

      {/* Bottom-Right Aligned Chat Window */}
      <AnimatePresence>
        {isOpen && (
          <Portal>
            <motion.div
              initial={{ x: '100%', opacity: 0 }}
              animate={{ x: 0, opacity: 1 }}
              exit={{ x: '100%', opacity: 0 }}
              transition={{ duration: 0.3, ease: 'easeInOut' }}
              style={{
                position: 'fixed',
                bottom: '80px',
                right: '20px',
                zIndex: 999,
                width: '400px',
                maxHeight: '70vh',
                maxWidth: '90vw',
              }}
            >
              <Box
                bg={cardBg}
                border="2px solid"
                borderColor={COLORS.primary}
                borderRadius="2xl"
                boxShadow="2xl"
                overflow="hidden"
              >
                <Box
                  height="60vh"
                  overflowY="auto"
                  p={4}
                  bg={lightBg}
                  display="flex"
                  flexDirection="column"
                >
                  <HStack justify="space-between" mb={2}>
                    <Text fontWeight="bold" color={textColor}>
                      FLAME STS Assistant
                    </Text>
                    <IconButton
                      aria-label="Close Chat"
                      icon={<CloseIcon />}
                      onClick={onClose}
                      variant="ghost"
                      size="sm"
                    />
                  </HStack>
                  <VStack spacing={3} align="stretch" flex={1}>
                    {messages.length === 0 && !isLoading && (
                      <Text textAlign="center" color={useColorModeValue(COLORS.textSecondary, 'gray.400')} mt={8}>
                        Start a conversation with our FLAME STS Assistant!
                      </Text>
                    )}
                    {messages.map((msg, index) => (
                      <motion.div
                        key={index}
                        initial={{ opacity: 0, y: 20 }}
                        animate={{ opacity: 1, y: 0 }}
                        transition={{ duration: 0.3, delay: index * 0.1 }}
                      >
                        <HStack
                          justify={msg.sender === 'user' ? 'flex-end' : 'flex-start'}
                          spacing={2}
                          w="full"
                        >
                          <Box
                            maxW="70%"
                            p={3}
                            borderRadius="lg"
                            bg={msg.sender === 'user' ? userBubbleBg : botBubbleBg}
                            color={textColor}
                            boxShadow="sm"
                          >
                            <Text
                              fontSize="sm"
                              whiteSpace="pre-line"
                              dangerouslySetInnerHTML={renderMessageText(msg.message)}
                            />
                            {msg.intent && msg.sender === 'bot' && (
                              <Text fontSize="xs" color={useColorModeValue(COLORS.textSecondary, 'gray.400')} mt={1}>
                                (Intent: {msg.intent})
                              </Text>
                            )}
                            <Text fontSize="xs" color={useColorModeValue(COLORS.textSecondary, 'gray.400')} mt={1}>
                              {new Date(msg.timestamp).toLocaleTimeString()}
                            </Text>
                          </Box>
                        </HStack>
                      </motion.div>
                    ))}
                    {isLoading && (
                      <HStack justify="flex-start" spacing={2}>
                        <Box
                          maxW="70%"
                          p={3}
                          borderRadius="lg"
                          bg={botBubbleBg}
                          color={textColor}
                          boxShadow="sm"
                        >
                          <HStack>
                            <Spinner size="sm" color={COLORS.primary} />
                            <Text fontSize="sm">STS Assistant is thinking...</Text>
                          </HStack>
                        </Box>
                      </HStack>
                    )}
                    <div ref={messagesEndRef} />
                  </VStack>
                </Box>
                <HStack p={4} borderTop="1px solid" borderColor={useColorModeValue(COLORS.border, 'gray.600')} bg={cardBg}>
                  <Input
                    placeholder="Type your message..."
                    value={inputMessage}
                    onChange={(e) => setInputMessage(e.target.value)}
                    onKeyPress={handleKeyPress}
                    borderRadius="md"
                    _focus={{ borderColor: COLORS.primary }}
                    isDisabled={isLoading}
                    flex={1}
                  />
                  <IconButton
                    aria-label="New Chat"
                    icon={<AddIcon />}
                    onClick={handleNewSession}
                    variant="ghost"
                    colorScheme="gray"
                  />
                  <IconButton
                    aria-label="Send Message"
                    icon={<ChevronRightIcon />}
                    onClick={handleSendMessage}
                    isLoading={isLoading}
                    colorScheme="blue"
                    isDisabled={!inputMessage.trim() || isLoading}
                  />
                </HStack>
              </Box>
            </motion.div>
          </Portal>
        )}
      </AnimatePresence>
    </>
  );
};

export default ChatbotModal;