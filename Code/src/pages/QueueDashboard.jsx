import { useState, useEffect, useCallback } from 'react';
import { io } from "socket.io-client";
import { motion } from 'framer-motion';
import {
  Box,
  SimpleGrid,
  Card,
  CardBody,
  CardHeader,
  Button,
  Icon,
  Text,
  VStack,
  HStack,
  useDisclosure,
  useColorModeValue,
  Table as ChakraTable,
  Thead,
  Tbody,
  Tr,
  Th,
  Td,
  Modal,
  ModalOverlay,
  ModalContent,
  ModalHeader,
  ModalCloseButton,
  ModalBody,
  ModalFooter,
} from '@chakra-ui/react';
import { FaClock, FaUserPlus, FaCalendarCheck, FaTrash } from 'react-icons/fa';
import { queueDashboardService } from '../services/QueueDashboardService';

const socket = io('https://studenttracking.in:5173');

function QueueDashboard() {
  const [waitingQueues, setWaitingQueues] = useState([]);
  const [activeQueues, setActiveQueues] = useState([]);
  const [currentTime, setCurrentTime] = useState(new Date().toLocaleTimeString());
  const { isOpen, onOpen, onClose } = useDisclosure();
  const [fontSize, setFontSize] = useState('md');

  // Adjust font sizes based on screen resolution
  useEffect(() => {
    const updateFontSize = () => {
      const width = window.innerWidth;
      if (width >= 1920) {
        setFontSize('xl'); // Large font for 1080p or higher
      } else if (width >= 1280) {
        setFontSize('lg'); // Medium font for 720p
      } else {
        setFontSize('md'); // Default for smaller screens
      }
    };
    updateFontSize();
    window.addEventListener('resize', updateFontSize);
    return () => window.removeEventListener('resize', updateFontSize);
  }, []);

  // Debounced fetchData to prevent frequent updates
  const fetchData = useCallback(async () => {
    try {
      const [waiting, active] = await Promise.all([
        queueDashboardService.getWaitingQueues(),
        queueDashboardService.getActiveQueues(),
      ]);
      setWaitingQueues(waiting);
      setActiveQueues(active);
    } catch (error) {
      console.error('Failed to fetch queue data:', error);
    }
  }, []);

  useEffect(() => {
    fetchData();

    let debounceTimeout;
    socket.on('queueUpdate', () => {
      clearTimeout(debounceTimeout);
      debounceTimeout = setTimeout(() => {
        fetchData();
      }, 1000); // Debounce updates by 1 second
    });

    const timeInterval = setInterval(() => {
      setCurrentTime(new Date().toLocaleTimeString());
    }, 1000);

    return () => {
      socket.off('queueUpdate');
      clearTimeout(debounceTimeout);
      clearInterval(timeInterval);
    };
  }, [fetchData]);

  const handleSetQueueOn = async (id) => {
    try {
      await queueDashboardService.setQueueOn(id);
      fetchData();
    } catch (error) {
      console.error('Failed to set queue to ON:', error);
    }
  };

  const handleSetQueueOff = async (id) => {
    try {
      await queueDashboardService.setQueueOff(id);
      fetchData();
    } catch (error) {
      console.error('Failed to set queue to OFF:', error);
    }
  };

  const handleDeleteQueue = async (id) => {
    try {
      await queueDashboardService.deleteQueue(id);
      fetchData();
    } catch (error) {
      console.error('Failed to delete queue:', error);
    }
  };

  const MotionTr = motion(Tr);

  return (
    <Box p={{ base: 4, md: 8 }} bg={useColorModeValue('gray.50', 'gray.800')}>
      <Card mb={4} shadow="md" borderWidth="1px">
        <CardBody>
          <HStack justifyContent="space-between">
            <Text fontSize={fontSize === 'xl' ? '2xl' : 'xl'} fontWeight="bold">
              <Icon as={FaClock} mr={2} /> Service Queue Dashboard
            </Text>
            <Text fontSize={fontSize}>{new Date().toLocaleDateString()} {currentTime}</Text>
          </HStack>
        </CardBody>
      </Card>

      <SimpleGrid columns={{ base: 1, md: 2 }} spacing={6}>
        <Card shadow="md" borderWidth="1px">
          <CardHeader>
            <HStack justifyContent="space-between">
              <Text fontSize={fontSize === 'xl' ? 'xl' : 'lg'} fontWeight="bold">
                <Icon as={FaUserPlus} mr={2} /> Waiting Queue
              </Text>
              <Button
                leftIcon={<Icon as={FaUserPlus} />}
                colorScheme="blue"
                fontSize={fontSize}
                onClick={onOpen}
              >
                Add Student
              </Button>
            </HStack>
          </CardHeader>
          <CardBody>
            <ChakraTable variant="simple">
              <Thead>
                <Tr>
                  <Th fontSize={fontSize}>Student ID</Th>
                  <Th fontSize={fontSize}>Name</Th>
                  <Th fontSize={fontSize}>Department</Th>
                  <Th fontSize={fontSize}>Actions</Th>
                </Tr>
              </Thead>
              <Tbody>
                {waitingQueues.map((queue) => (
                  <MotionTr
                    key={queue.id}
                    initial={{ opacity: 0, x: -50 }}
                    animate={{ opacity: 1, x: 0 }}
                    transition={{ duration: 0.3 }}
                  >
                    <Td fontSize={fontSize}>{queue.EmployeeId}</Td>
                    <Td fontSize={fontSize}>{queue.EmployeeName}</Td>
                    <Td fontSize={fontSize}>{queue.Department}</Td>
                    <Td>
                      <Button
                        size="sm"
                        colorScheme="red"
                        fontSize={fontSize}
                        leftIcon={<Icon as={FaTrash} />}
                        onClick={() => handleDeleteQueue(queue.id)}
                      >
                        Delete
                      </Button>
                    </Td>
                  </MotionTr>
                ))}
              </Tbody>
            </ChakraTable>
          </CardBody>
        </Card>

        <Card shadow="md" borderWidth="1px">
          <CardHeader>
            <Text fontSize={fontSize === 'xl' ? 'xl' : 'lg'} fontWeight="bold">
              <Icon as={FaCalendarCheck} mr={2} /> Active Services
            </Text>
          </CardHeader>
          <CardBody>
            <ChakraTable variant="simple">
              <Thead>
                <Tr>
                  <Th fontSize={fontSize}>Student ID</Th>
                  <Th fontSize={fontSize}>Name</Th>
                  <Th fontSize={fontSize}>Department</Th>
                  <Th fontSize={fontSize}>Counter</Th>
                  <Th fontSize={fontSize}>Actions</Th>
                </Tr>
              </Thead>
              <Tbody>
                {activeQueues.map((queue) => (
                  <MotionTr
                    key={queue.id}
                    initial={{ opacity: 0, x: -50 }}
                    animate={{ opacity: 1, x: 0 }}
                    transition={{ duration: 0.3 }}
                  >
                    <Td fontSize={fontSize}>{queue.EmployeeId}</Td>
                    <Td fontSize={fontSize}>{queue.EmployeeName}</Td>
                    <Td fontSize={fontSize}>{queue.Department}</Td>
                    <Td fontSize={fontSize}>{queue.Counter ? queue.Counter.CounterName : 'N/A'}</Td>
                    <Td>
                      <Button
                        size="sm"
                        colorScheme="red"
                        fontSize={fontSize}
                        onClick={() => handleSetQueueOff(queue.id)}
                      >
                        End
                      </Button>
                    </Td>
                  </MotionTr>
                ))}
              </Tbody>
            </ChakraTable>
          </CardBody>
        </Card>
      </SimpleGrid>

      <Modal isOpen={isOpen} onClose={onClose}>
        <ModalOverlay />
        <ModalContent>
          <ModalHeader fontSize={fontSize}>Add Student to Queue</ModalHeader>
          <ModalCloseButton />
          <ModalBody>
            <Text fontSize={fontSize}>Manual queue creation to be implemented.</Text>
          </ModalBody>
          <ModalFooter>
            <Button colorScheme="blue" mr={3} fontSize={fontSize} onClick={onClose}>
              Save
            </Button>
            <Button variant="ghost" fontSize={fontSize} onClick={onClose}>Close</Button>
          </ModalFooter>
        </ModalContent>
      </Modal>
    </Box>
  );
}

export default QueueDashboard;
