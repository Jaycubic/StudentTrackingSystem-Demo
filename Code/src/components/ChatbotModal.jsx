// components/ChatbotModal.jsx
import { useState, useEffect, useRef } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import {
  Box,
  IconButton,
  Input,
  Button,
  Text,
  VStack,
  HStack,
  Spinner,
  useDisclosure,
  useColorModeValue,
  useToast,
  Portal,
} from '@chakra-ui/react';
import MachineLearningIcon from '../assets/machine-learning.png'; // Adjust path as needed
import { chatbotService } from '../services/ChatbotService';

const ChatbotModal = ({ userId = null }) => {
  const { isOpen, onOpen, onClose } = useDisclosure();
  const [messages, setMessages] = useState([]);
  const [inputMessage, setInputMessage] = useState('');
  const [isLoading, setIsLoading] = useState(false);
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
            bg={COLORS.primary}
            color="white"
            borderRadius="full"
            boxShadow="lg"
            _hover={{ bg: COLORS.primary + 'CC' }}
            icon={
              <Box
                as="img"
                src={MachineLearningIcon}
                alt="Chatbot"
                w={6}
                h={6}
                borderRadius="full"
                objectFit="cover"
              />
            }
          />
        </motion.div>
      </Box>

      {/* Bottom-Aligned Chat Window */}
      <AnimatePresence>
        {isOpen && (
          <Portal>
            <motion.div
              initial={{ y: '100%' }}
              animate={{ y: 0 }}
              exit={{ y: '100%' }}
              transition={{ duration: 0.3, ease: 'easeInOut' }}
              style={{
                position: 'fixed',
                bottom: 0,
                left: 0,
                right: 0,
                zIndex: 999,
                maxHeight: '80vh',
                width: '100%',
                maxWidth: '500px',
                margin: '0 auto',
              }}
            >
              <Box
                bg={cardBg}
                borderTop="2px solid"
                borderColor={COLORS.primary}
                borderTopRadius="2xl"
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
                            <Text fontSize="sm">{msg.message}</Text>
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
                          <Text fontSize="sm">Typing...</Text>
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
                  <Button
                    onClick={handleSendMessage}
                    isLoading={isLoading}
                    colorScheme="blue"
                    px={6}
                    isDisabled={isLoading}
                    ml={2}
                  >
                    Send
                  </Button>
                  <IconButton
                    aria-label="Close Chat"
                    icon={<Text fontSize="xl">×</Text>}
                    onClick={onClose}
                    variant="ghost"
                    ml={2}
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