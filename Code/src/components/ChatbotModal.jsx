// components/ChatbotModal.jsx
import { useState, useEffect, useRef } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import {
  Box,
  IconButton,
  Modal,
  ModalOverlay,
  ModalContent,
  ModalBody,
  Input,
  Button,
  Text,
  VStack,
  HStack,
  Spinner,
  useDisclosure,
  useColorModeValue,
  useToast,
} from '@chakra-ui/react';
import MachineLearningIcon from '../assets/machine-learning.png'; // Adjust path as needed
import { chatbotService } from '../services/ChatbotService';

const ChatbotModal = ({ userId = null }) => {  // userId optional, can be passed or use from localStorage
  const { isOpen, onOpen, onClose } = useDisclosure();
  const [messages, setMessages] = useState([]);
  const [inputMessage, setInputMessage] = useState('');
  const [isLoading, setIsLoading] = useState(false);
  const [isLoadingHistory, setIsLoadingHistory] = useState(false);
  const messagesEndRef = useRef(null);
  const toast = useToast();

  const user = JSON.parse(localStorage.getItem('user')) || {};
  const currentUserId = userId || user.id || 'anonymous';

  useEffect(() => {
    // Load history on mount if userId provided
    if (currentUserId !== 'anonymous') {
      loadHistory();
    }
  }, [currentUserId]);

  const loadHistory = async () => {
    setIsLoadingHistory(true);
    try {
      const history = await chatbotService.getConversationHistory(currentUserId);
      setMessages(history);
    } catch (error) {
      toast({
        title: 'Error loading chat history',
        description: 'Unable to fetch previous conversations. Starting fresh.',
        status: 'warning',
        duration: 4000,
      });
      setMessages([]); // Ensure empty on error
    } finally {
      setIsLoadingHistory(false);
    }
  };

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

      {/* Modal */}
      <AnimatePresence>
        {isOpen && (
          <Modal isOpen={isOpen} onClose={onClose} size="md" isCentered>
            <ModalOverlay />
            <ModalContent maxHeight="80vh" bg={cardBg} borderRadius="xl">
              <ModalBody p={0}>
                <Box height="60vh" overflowY="auto" p={4} bg={lightBg}>
                  <VStack spacing={3} align="stretch">
                    {(messages.length === 0 && !isLoading && !isLoadingHistory) && (
                      <Text textAlign="center" color={useColorModeValue(COLORS.textSecondary, 'gray.400')} mt={8}>
                        Start a conversation with our Infirmary Assistant!
                      </Text>
                    )}
                    {isLoadingHistory && (
                      <HStack justify="center" mt={8}>
                        <Spinner size="md" color={COLORS.primary} />
                        <Text>Loading chat history...</Text>
                      </HStack>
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
                <HStack p={4} borderTop="1px solid" borderColor={useColorModeValue(COLORS.border, 'gray.600')}>
                  <Input
                    placeholder="Type your message..."
                    value={inputMessage}
                    onChange={(e) => setInputMessage(e.target.value)}
                    onKeyPress={handleKeyPress}
                    borderRadius="md"
                    _focus={{ borderColor: COLORS.primary }}
                    isDisabled={isLoading}
                  />
                  <Button
                    onClick={handleSendMessage}
                    isLoading={isLoading}
                    colorScheme="blue"
                    px={6}
                    isDisabled={isLoading}
                  >
                    Send
                  </Button>
                </HStack>
              </ModalBody>
            </ModalContent>
          </Modal>
        )}
      </AnimatePresence>
    </>
  );
};

export default ChatbotModal;