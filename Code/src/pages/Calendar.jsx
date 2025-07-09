import { useState, useEffect } from 'react';
import {
  Box,
  Button,
  Table,
  Thead,
  Tbody,
  Tr,
  Th,
  Td,
  HStack,
  VStack,
  useDisclosure,
  Flex,
  Text,
  Card,
  useToast,
  useColorModeValue,
  Modal,
  ModalOverlay,
  ModalContent,
  ModalHeader,
  ModalBody,
  ModalCloseButton,
  FormControl,
  FormLabel,
  Input,
  Select,
  FormErrorMessage,
} from '@chakra-ui/react';
import {
  PlusIcon,
  MapPinIcon,
  BuildingOfficeIcon,
  UsersIcon,
} from '@heroicons/react/24/outline';
import { departmentService } from '../services/departmentService';
import { locationService } from '../services/locationService';
import { organizationService } from '../services/organizationService';
import { format } from 'date-fns';

function AssignCounterForm({ onSubmit, onCancel }) {
  const [formData, setFormData] = useState({
    employeeCode: '',
    employeeName: '',
    department: '',
    username: '',
    email: '',
  });
  const [departments, setDepartments] = useState([]);
  const [errors, setErrors] = useState({});
  const [isSubmitting, setIsSubmitting] = useState(false);
  const toast = useToast();

  useEffect(() => {
    const loadDepartments = async () => {
      try {
        const data = await departmentService.getDepartments();
        setDepartments(data);
      } catch (error) {
        toast({
          title: 'Error loading departments',
          description: 'Could not load available departments',
          status: 'error',
          duration: 3000,
        });
      }
    };
    loadDepartments();
  }, []);

  const validateForm = () => {
    const newErrors = {};
    if (!formData.employeeCode.trim()) newErrors.employeeCode = 'Employee Code is required';
    if (!formData.employeeName.trim()) newErrors.employeeName = 'Employee Name is required';
    if (!formData.department) newErrors.department = 'Department is required';
    if (!formData.username.trim()) newErrors.username = 'Username is required';
    else if (formData.username.length < 2) newErrors.username = 'Username must be at least 2 characters';
    if (!formData.email.trim()) newErrors.email = 'Email is required';
    else if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(formData.email)) newErrors.email = 'Please enter a valid email address';
    
    setErrors(newErrors);
    return Object.keys(newErrors).length === 0;
  };

  const handleChange = (e) => {
    const { name, value } = e.target;
    setFormData(prev => ({ ...prev, [name]: value }));
    if (errors[name]) setErrors(prev => ({ ...prev, [name]: undefined }));
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (validateForm()) {
      setIsSubmitting(true);
      try {
        await onSubmit(formData);
        toast({
          title: 'Success',
          description: 'Counter assigned successfully',
          status: 'success',
          duration: 3000,
        });
      } catch (error) {
        toast({
          title: 'Error',
          description: error.response?.data?.message || 'Failed to assign counter',
          status: 'error',
          duration: 3000,
        });
      } finally {
        setIsSubmitting(false);
      }
    } else {
      toast({
        title: 'Form Validation Error',
        description: 'Please check the form for errors',
        status: 'error',
        duration: 3000,
      });
    }
  };

  return (
    <VStack as="form" spacing={4} onSubmit={handleSubmit}>
      <FormControl isInvalid={!!errors.employeeCode} isRequired>
        <FormLabel>Employee Code</FormLabel>
        <Input
          name="employeeCode"
          value={formData.employeeCode}
          onChange={handleChange}
          placeholder="Enter employee code"
          onBlur={validateForm}
        />
        <FormErrorMessage>{errors.employeeCode}</FormErrorMessage>
      </FormControl>
      <FormControl isInvalid={!!errors.employeeName} isRequired>
        <FormLabel>Employee Name</FormLabel>
        <Input
          name="employeeName"
          value={formData.employeeName}
          onChange={handleChange}
          placeholder="Enter employee name"
          onBlur={validateForm}
        />
        <FormErrorMessage>{errors.employeeName}</FormErrorMessage>
      </FormControl>
      <FormControl isInvalid={!!errors.department} isRequired>
        <FormLabel>Department</FormLabel>
        <Select
          name="department"
          value={formData.department}
          onChange={handleChange}
          placeholder="Select department"
          onBlur={validateForm}
        >
          {departments.map(dept => (
            <option key={dept.id} value={dept.departmentName}>{dept.departmentName}</option>
          ))}
        </Select>
        <FormErrorMessage>{errors.department}</FormErrorMessage>
      </FormControl>
      <FormControl isInvalid={!!errors.username} isRequired>
        <FormLabel>Username</FormLabel>
        <Input
          name="username"
          value={formData.username}
          onChange={handleChange}
          placeholder="Enter username"
          onBlur={validateForm}
        />
        <FormErrorMessage>{errors.username}</FormErrorMessage>
      </FormControl>
      <FormControl isInvalid={!!errors.email} isRequired>
        <FormLabel>Email</FormLabel>
        <Input
          name="email"
          type="email"
          value={formData.email}
          onChange={handleChange}
          placeholder="Enter email address"
          onBlur={validateForm}
        />
        <FormErrorMessage>{errors.email}</FormErrorMessage>
      </FormControl>
      <HStack spacing={3} justify="flex-end" pt={4}>
        <Button variant="outline" onClick={onCancel}>Cancel</Button>
        <Button type="submit" colorScheme="blue" isLoading={isSubmitting}>Assign Counter</Button>
      </HStack>
    </VStack>
  );
}

function Services() {
  const [departments, setDepartments] = useState([]);
  const [locations, setLocations] = useState([]);
  const [organizations, setOrganizations] = useState([]);
  const [selectedModal, setSelectedModal] = useState(null);
  const [isLoading, setIsLoading] = useState(true);
  const [assignedUsers, setAssignedUsers] = useState([
    { id: 1, name: 'John Doe', counter: 'Counter 1', createdAt: new Date() },
    { id: 2, name: 'Jane Smith', counter: 'Counter 2', createdAt: new Date() },
  ]); // Sample data
  const { isOpen: isModalOpen, onOpen: onModalOpen, onClose: onModalClose } = useDisclosure();
  const { isOpen: isAssignOpen, onOpen: onAssignOpen, onClose: onAssignClose } = useDisclosure();
  const toast = useToast();
  const bgColor = useColorModeValue('white', 'gray.800');
  const textColor = useColorModeValue('gray.600', 'gray.300');
  const headerBg = useColorModeValue('gray.50', 'gray.700');
  const borderColor = useColorModeValue('gray.200', 'gray.600');

  useEffect(() => {
    loadData();
  }, []);

  const loadData = async () => {
    setIsLoading(true);
    try {
      setDepartments(await departmentService.getDepartments());
      setLocations(await locationService.getLocations());
      setOrganizations(await organizationService.getOrganizations());
    } catch {
      toast({ title: 'Error loading data', status: 'error', duration: 3000 });
    } finally {
      setIsLoading(false);
    }
  };

  const openModal = (type) => {
    setSelectedModal(type);
    onModalOpen();
  };

  const handleAssignSubmit = async (data) => {
    try {
      // Placeholder for backend call
      setAssignedUsers(prev => [...prev, { id: prev.length + 1, name: data.employeeName, counter: `Counter ${prev.length + 1}`, createdAt: new Date() }]);
      onAssignClose();
    } catch {
      toast({ title: 'Error assigning counter', status: 'error', duration: 3000 });
    }
  };

  const formatDate = date => {
    try { return format(new Date(date), 'MMM dd, yyyy'); }
    catch { return 'N/A'; }
  };

  const renderTable = () => {
    const data = selectedModal === 'department' ? departments : selectedModal === 'location' ? locations : organizations;
    const columns = selectedModal === 'department' ? 
      ['ID', 'Name', 'Location', 'HOD Name', 'HOD Email', 'Created At'] :
      selectedModal === 'location' ?
      ['ID', 'Name', 'Organization', 'Device ID', 'Created At'] :
      ['ID', 'Name', 'Address', 'Phone Number', 'Email', 'Created At'];

    return (
      <Box overflowX="auto">
        <Table>
          <Thead bg={headerBg}>
            <Tr>
              {columns.map((col, index) => (
                <Th key={index} borderColor={borderColor}>{col}</Th>
              ))}
            </Tr>
          </Thead>
          <Tbody>
            {isLoading ? (
              <Tr>
                <Td colSpan={columns.length} textAlign="center" py={8} borderColor={borderColor}>
                  Loading...
                </Td>
              </Tr>
            ) : data.length === 0 ? (
              <Tr>
                <Td colSpan={columns.length} textAlign="center" py={8} borderColor={borderColor}>
                  No {selectedModal}s found
                </Td>
              </Tr>
            ) : (
              data.map(item => (
                <Tr key={item.id}>
                  <Td borderColor={borderColor}>{item.id}</Td>
                  <Td borderColor={borderColor}>
                    {selectedModal === 'department' ? item.departmentName : selectedModal === 'location' ? item.locationName : item.name}
                  </Td>
                  {selectedModal === 'department' && (
                    <>
                      <Td borderColor={borderColor}>{item.locationName}</Td>
                      <Td borderColor={borderColor}>{item.hodName || 'N/A'}</Td>
                      <Td borderColor={borderColor}>{item.hodEmail || 'N/A'}</Td>
                    </>
                  )}
                  {selectedModal === 'location' && (
                    <>
                      <Td borderColor={borderColor}>{item.OrganizationName}</Td>
                      <Td borderColor={borderColor}>{item.DeviceId}</Td>
                    </>
                  )}
                  {selectedModal === 'organization' && (
                    <>
                      <Td borderColor={borderColor}>{item.address}</Td>
                      <Td borderColor={borderColor}>{item.phoneNumber}</Td>
                      <Td borderColor={borderColor}>{item.email}</Td>
                    </>
                  )}
                  <Td borderColor={borderColor}>{formatDate(item.createdAt)}</Td>
                </Tr>
              ))
            )}
          </Tbody>
        </Table>
      </Box>
    );
  };

  return (
    <Box p={8}>
      <Card variant="outline" bg={bgColor} border="1px solid" borderColor="#304945" overflow="hidden">
        <Box px={6} py={4}>
          <Flex justify="space-between" align="center" mb={4}>
            <Text fontSize="2xl" fontWeight="bold">Services</Text>
            <HStack spacing={3}>
              <Button leftIcon={<MapPinIcon className="h-5 w-5" />} onClick={() => openModal('location')} colorScheme="teal">
                Location
              </Button>
              <Button leftIcon={<BuildingOfficeIcon className="h-5 w-5" />} onClick={() => openModal('organization')} colorScheme="teal">
                Organization
              </Button>
              <Button leftIcon={<UsersIcon className="h-5 w-5" />} onClick={() => openModal('department')} colorScheme="teal">
                Department
              </Button>
            </HStack>
          </Flex>
          <Text color={textColor} fontSize="sm" mb={4}>
            Manage locations, organizations, and departments
          </Text>
        </Box>

        <Box mt={8}>
          <Text fontSize="xl" fontWeight="bold" mb={4}>Assigned Users</Text>
          <Box overflowX="auto">
            <Table>
              <Thead bg={headerBg}>
                <Tr>
                  <Th borderColor={borderColor}>ID</Th>
                  <Th borderColor={borderColor}>Name</Th>
                  <Th borderColor={borderColor}>Counter</Th>
                  <Th borderColor={borderColor}>Created At</Th>
                </Tr>
              </Thead>
              <Tbody>
                {assignedUsers.length === 0 ? (
                  <Tr>
                    <Td colSpan={4} textAlign="center" py={8} borderColor={borderColor}>
                      No users assigned
                    </Td>
                  </Tr>
                ) : (
                  assignedUsers.map(user => (
                    <Tr key={user.id}>
                      <Td borderColor={borderColor}>{user.id}</Td>
                      <Td borderColor={borderColor}>{user.name}</Td>
                      <Td borderColor={borderColor}>{user.counter}</Td>
                      <Td borderColor={borderColor}>{formatDate(user.createdAt)}</Td>
                    </Tr>
                  ))
                )}
              </Tbody>
            </Table>
          </Box>
        </Box>
      </Card>

      <Modal isOpen={isModalOpen} onClose={onModalClose} size="xl">
        <ModalOverlay />
        <ModalContent>
          <ModalHeader>{selectedModal ? selectedModal.charAt(0).toUpperCase() + selectedModal.slice(1) : ''}</ModalHeader>
          <ModalCloseButton />
          <ModalBody>
            <HStack spacing={3} mb={4} justify="flex-end">
              <Button leftIcon={<PlusIcon className="h-5 w-5" />} colorScheme="blue">
                Add
              </Button>
              <Button colorScheme="blue" onClick={onAssignOpen}>Assign Counter</Button>
            </HStack>
            {selectedModal && renderTable()}
          </ModalBody>
        </ModalContent>
      </Modal>

      <Modal isOpen={isAssignOpen} onClose={onAssignClose} size="lg">
        <ModalOverlay />
        <ModalContent>
          <ModalHeader>Assign Counter</ModalHeader>
          <ModalCloseButton />
          <ModalBody>
            <AssignCounterForm onSubmit={handleAssignSubmit} onCancel={onAssignClose} />
          </ModalBody>
        </ModalContent>
      </Modal>
    </Box>
  );
}

export default Services;
